use std::net::{SocketAddr, TcpListener, TcpStream};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
use tauri_plugin_shell::ShellExt;

/// Port historique : le garder tant qu'il est libre préserve l'origine web
/// (donc le localStorage : réglages, hôtes, mode…) d'un lancement à l'autre.
const PREFERRED_PORT: u16 = 5555;

struct RelayChild(Mutex<Option<CommandChild>>);

/// Liens du chat : seuls http(s) et mailto sont ouverts (navigateur / client mail par défaut).
fn is_external_url(url: &str) -> bool {
    let lower = url.trim().to_ascii_lowercase();
    lower.starts_with("https://") || lower.starts_with("http://") || lower.starts_with("mailto:")
}

/// L'interface elle-même (relais local) : la seule origine où la fenêtre a le droit de naviguer.
fn is_app_origin(url: &tauri::Url) -> bool {
    matches!(url.host_str(), Some("127.0.0.1") | Some("localhost"))
}

/// Extensions qui lanceraient un programme : on montre le fichier dans le Finder au lieu de l'ouvrir.
const EXECUTABLE_EXTENSIONS: &[&str] = &[
    "app", "command", "sh", "bash", "zsh", "tool", "terminal", "scpt", "applescript", "pkg", "mpkg", "dmg",
    "workflow", "action", "jar", "py", "rb", "pl", "osascript", "webloc", "inetloc", "fileloc",
];

fn should_reveal_only(path: &std::path::Path) -> bool {
    let ext = path.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()).unwrap_or_default();
    if EXECUTABLE_EXTENSIONS.contains(&ext.as_str()) {
        return true;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if path.is_file() {
            if let Ok(meta) = std::fs::metadata(path) {
                return meta.permissions().mode() & 0o111 != 0;
            }
        }
    }
    false
}

fn open_with_system(args: &[&str]) -> Result<(), String> {
    Command::new("open")
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map(|_| ())
        .map_err(|error| format!("Impossible d'ouvrir : {error}"))
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    if !is_external_url(&url) {
        return Err("Seuls les liens http(s) et mailto peuvent être ouverts.".into());
    }
    open_with_system(&[url.trim()])
}

/// Chemin cité par l'agent : dossier → Finder ; fichier → application par défaut ; exécutable → montré dans le Finder.
#[tauri::command]
fn open_local_path(path: String) -> Result<(), String> {
    let target = std::path::PathBuf::from(&path);
    if !target.is_absolute() {
        return Err("Chemin relatif refusé.".into());
    }
    if !target.exists() {
        return Err(format!("Introuvable : {path}"));
    }
    let as_str = target.to_string_lossy().to_string();
    if should_reveal_only(&target) {
        open_with_system(&["-R", &as_str])
    } else {
        open_with_system(&[&as_str])
    }
}


static EXITING: AtomicBool = AtomicBool::new(false);

/// Lancée depuis le Finder, l'app hérite d'un PATH minimal (/usr/bin:/bin…) : les CLI installées par
/// l'utilisateur (claude, codex, opencode…) sont alors introuvables pour le démon Paseo.
/// On complète le PATH avec les dossiers usuels qui existent, sans passer devant ceux déjà présents.
fn enriched_path(home: &std::path::Path, current: &str) -> String {
    let mut entries: Vec<std::path::PathBuf> = std::env::split_paths(current).collect();
    let mut candidates: Vec<std::path::PathBuf> = [".local/bin", ".bun/bin", ".opencode/bin", ".claude/local", ".cargo/bin", ".volta/bin", ".npm-global/bin"]
        .iter()
        .map(|dir| home.join(dir))
        .collect();
    // nvm : versions installées, la plus récente d'abord.
    let nvm_root = home.join(".nvm/versions/node");
    if let Ok(read) = std::fs::read_dir(&nvm_root) {
        let mut versions: Vec<String> = read.flatten().filter_map(|entry| entry.file_name().into_string().ok()).collect();
        let key = |name: &str| -> Vec<u64> { name.trim_start_matches('v').split('.').map(|part| part.parse().unwrap_or(0)).collect() };
        versions.sort_by(|a, b| key(b).cmp(&key(a)));
        candidates.extend(versions.into_iter().map(|version| nvm_root.join(version).join("bin")));
    }
    candidates.extend(["/opt/homebrew/bin", "/opt/homebrew/sbin", "/usr/local/bin", "/usr/local/sbin"].iter().map(std::path::PathBuf::from));
    for dir in candidates {
        if dir.is_dir() && !entries.contains(&dir) {
            entries.push(dir);
        }
    }
    std::env::join_paths(entries).map(|joined| joined.to_string_lossy().into_owned()).unwrap_or_else(|_| current.to_string())
}

/// PATH du shell de connexion de l'utilisateur, comme `inheritLoginShellEnv` de Paseo :
/// `$SHELL -i -l -c`, puis repli non interactif. Le shell est tué s'il dépasse `timeout`.
fn login_shell_path(timeout: Duration) -> Option<String> {
    let shell = std::env::var("SHELL").ok().filter(|value| !value.is_empty()).unwrap_or_else(|| "/bin/zsh".into());
    let mark = format!("gar{}x", std::process::id());
    let script = format!("printf '%s' \"{mark}$PATH{mark}\"");
    for args in [vec!["-i", "-l", "-c"], vec!["-l", "-c"]] {
        let Ok(mut child) = Command::new(&shell)
            .args(&args)
            .arg(&script)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
        else {
            continue;
        };
        let started = std::time::Instant::now();
        let finished = loop {
            match child.try_wait() {
                Ok(Some(_)) => break true,
                Ok(None) if started.elapsed() < timeout => thread::sleep(Duration::from_millis(50)),
                _ => break false,
            }
        };
        if !finished {
            let _ = child.kill();
            let _ = child.wait();
            continue;
        }
        let mut output = String::new();
        if let Some(mut stdout) = child.stdout.take() {
            use std::io::Read;
            let _ = stdout.read_to_string(&mut output);
        }
        if let Some(path) = extract_marked(&output, &mark) {
            return Some(path);
        }
    }
    None
}

fn extract_marked(output: &str, mark: &str) -> Option<String> {
    let start = output.find(mark)? + mark.len();
    let end = start + output[start..].find(mark)?;
    let value = output[start..end].trim();
    (!value.is_empty()).then(|| value.to_string())
}

/// Ajoute à `base` les dossiers de `extra` qui n'y figurent pas encore, sans changer l'ordre existant.
fn merge_paths(base: &str, extra: &str) -> String {
    let mut entries: Vec<std::path::PathBuf> = std::env::split_paths(base).collect();
    for dir in std::env::split_paths(extra) {
        if !dir.as_os_str().is_empty() && !entries.contains(&dir) {
            entries.push(dir);
        }
    }
    std::env::join_paths(entries).map(|joined| joined.to_string_lossy().into_owned()).unwrap_or_else(|_| base.to_string())
}

/// PATH statique (rapide) : celui du processus + dossiers usuels existants.
fn user_path() -> String {
    let current = std::env::var("PATH").unwrap_or_default();
    match std::env::var_os("HOME") {
        Some(home) => enriched_path(std::path::Path::new(&home), &current),
        None => current,
    }
}

/// PATH complet pour le démon : statique + shell de connexion (mise, asdf, nvm, volta… inclus). Peut prendre
/// quelques secondes : à n'appeler que depuis un thread d'arrière-plan.
fn full_user_path() -> String {
    let base = user_path();
    match login_shell_path(Duration::from_secs(10)) {
        Some(login) => merge_paths(&base, &login),
        None => base,
    }
}

/// Start Paseo's own background supervisor with its existing local profile.
/// The daemon is shared with other clients and outlives this window.
#[cfg(target_os = "macos")]
fn start_local_paseo_if_needed() {
    if ["PASEO_DAEMON_WS_URL", "PASEO_DAEMON_URL", "PASEO_WS_URL", "PASEO_URL", "PASEO_PORT"]
        .iter()
        .any(|key| std::env::var(key).is_ok_and(|value| !value.trim().is_empty()))
    {
        return;
    }
    // Veille : si Paseo.app est quitté, son daemon (enfant du superviseur de l'app) s'arrête avec lui.
    // On le relance dès que le port 6767 ne répond plus, pour que getaroom reste connecté.
    thread::spawn(|| {
        let address: SocketAddr = ([127, 0, 0, 1], 6767).into();
        let mut failures = 0u32;
        let path = full_user_path();
        while !EXITING.load(Ordering::SeqCst) {
            if TcpStream::connect_timeout(&address, Duration::from_millis(250)).is_ok() {
                failures = 0;
                thread::sleep(Duration::from_secs(3));
                continue;
            }
            let bundled_cli = "/Applications/Paseo.app/Contents/Resources/bin/paseo";
            let cli = if std::path::Path::new(bundled_cli).is_file() { bundled_cli } else { "paseo" };
            match Command::new(cli)
                .env("PATH", &path)
                .args(["daemon", "start", "--timeout", "15"])
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status()
            {
                Ok(status) if status.success() => failures = 0,
                result => {
                    failures = failures.saturating_add(1);
                    eprintln!("[getaroom] Impossible de démarrer le daemon Paseo : {result:?}");
                }
            }
            // Recul progressif (3 s → 30 s) si le démarrage échoue en boucle.
            thread::sleep(Duration::from_secs((3 * (1 + u64::from(failures))).min(30)));
        }
    });
}

fn pick_port() -> Result<u16, String> {
    for candidate in [PREFERRED_PORT, 0] {
        if let Ok(listener) = TcpListener::bind(("127.0.0.1", candidate)) {
            if let Ok(address) = listener.local_addr() {
                return Ok(address.port());
            }
        }
    }
    Err("Aucun port local disponible pour le relais Paseo.".into())
}

fn wait_for_relay(port: u16) -> Result<(), String> {
    let address: SocketAddr = ([127, 0, 0, 1], port).into();
    let deadline = Instant::now() + Duration::from_secs(15);
    while Instant::now() < deadline {
        if TcpStream::connect_timeout(&address, Duration::from_millis(250)).is_ok() {
            return Ok(());
        }
        thread::sleep(Duration::from_millis(80));
    }
    Err("Le relais Paseo local n'a pas démarré dans le délai imparti.".into())
}

/// Boîte de dialogue native sans dépendance supplémentaire.
fn show_fatal_dialog(message: &str) {
    let escaped = message.replace('\\', "\\\\").replace('"', "\\\"");
    let script = format!(
        "display dialog \"{escaped}\" with title \"getaroom\" buttons {{\"Quitter\"}} default button \"Quitter\" with icon stop"
    );
    let _ = Command::new("osascript").args(["-e", &script]).status();
}

fn fatal(message: &str) -> ! {
    eprintln!("[getaroom] {message}");
    show_fatal_dialog(message);
    std::process::exit(1);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_notification::init())
        // Mise à jour en direct (comme Paseo) : vérifie la release GitHub signée, télécharge, installe, redémarre.
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .invoke_handler(tauri::generate_handler![open_external_url, open_local_path])
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                std::fs::set_permissions(&data_dir, std::fs::Permissions::from_mode(0o700))?;
            }

            let port = pick_port().unwrap_or_else(|error| fatal(&error));
            #[cfg(target_os = "macos")]
            start_local_paseo_if_needed();
            let (mut events, child) = app
                .shell()
                .sidecar("getaroom-relay")?
                .env("GETAROOM_DATA_DIR", &data_dir)
                .env("GETAROOM_LOOPBACK_ONLY", "1")
                .env("GETAROOM_PARENT_PID", std::process::id().to_string())
                .env("PATH", user_path())
                .args(["--host", "127.0.0.1", "--port", &port.to_string()])
                .spawn()?;
            app.manage(RelayChild(Mutex::new(Some(child))));

            // Si le relais meurt pendant la session, l'interface devient muette :
            // on le dit clairement plutôt que de laisser un écran figé.
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                while let Some(event) = events.recv().await {
                    if let CommandEvent::Terminated(payload) = event {
                        if !EXITING.load(Ordering::SeqCst) {
                            let code = payload.code.map(|c| c.to_string()).unwrap_or_else(|| "inconnu".into());
                            show_fatal_dialog(&format!(
                                "Le relais Paseo local s'est arrêté (code {code}). getaroom va se fermer ; relance l'application."
                            ));
                            handle.exit(1);
                        }
                        break;
                    }
                }
            });

            wait_for_relay(port).unwrap_or_else(|error| fatal(&error));

            let url = format!("http://127.0.0.1:{port}")
                .parse()
                .map_err(|_| std::io::Error::other("URL du relais invalide"))?;
            let builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url))
                .title("getaroom")
                .inner_size(1480.0, 940.0)
                .min_inner_size(900.0, 640.0)
                // Le gestionnaire natif de glisser-déposer capte les fichiers avant la page : sans cette ligne,
                // les événements HTML5 `drop` (images déposées dans le chat) n'arrivent jamais au composer.
                .disable_drag_drop_handler()
                // Un lien cliqué ne doit jamais remplacer l'interface : http(s)/mailto partent dans le navigateur.
                .on_navigation(|url| {
                    if is_app_origin(url) {
                        return true;
                    }
                    if is_external_url(url.as_str()) {
                        let _ = open_with_system(&[url.as_str()]);
                    }
                    false
                })
                // target="_blank" / window.open : même traitement, sans ouvrir de fenêtre vide.
                .on_new_window(|url, _features| {
                    if is_external_url(url.as_str()) {
                        let _ = open_with_system(&[url.as_str()]);
                    }
                    tauri::webview::NewWindowResponse::Deny
                });
            #[cfg(target_os = "macos")]
            let builder = builder.title_bar_style(tauri::TitleBarStyle::Overlay).hidden_title(true);
            builder.build()?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .unwrap_or_else(|error| fatal(&format!("Erreur pendant le démarrage de getaroom : {error}")))
        .run(|app, event| {
            if matches!(event, tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit) {
                EXITING.store(true, Ordering::SeqCst);
            }
            if matches!(event, tauri::RunEvent::Exit) {
                if let Some(relay) = app.try_state::<RelayChild>() {
                    if let Some(child) = relay.0.lock().expect("verrou sidecar").take() {
                        let _ = child.kill();
                    }
                }
            }
        });
}

fn main() {
    run();
}

#[cfg(test)]
mod tests {
    use super::{enriched_path, is_external_url, should_reveal_only};
    use std::fs;

    #[test]
    fn only_web_and_mail_links_are_external() {
        assert!(is_external_url("https://paseo.sh"));
        assert!(is_external_url("HTTP://example.com"));
        assert!(is_external_url("mailto:a@b.c"));
        assert!(!is_external_url("file:///etc/passwd"));
        assert!(!is_external_url("javascript:alert(1)"));
        assert!(!is_external_url("/Applications/Calculator.app"));
    }

    #[test]
    fn executables_are_revealed_not_opened() {
        assert!(should_reveal_only(std::path::Path::new("/tmp/x.command")));
        assert!(should_reveal_only(std::path::Path::new("/Applications/Foo.app")));
        assert!(!should_reveal_only(std::path::Path::new("/tmp/does-not-exist.ts")));
    }

    fn temp_home(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("getaroom-path-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn adds_existing_user_dirs_after_the_current_path() {
        let home = temp_home("add");
        fs::create_dir_all(home.join(".local/bin")).unwrap();
        fs::create_dir_all(home.join(".bun/bin")).unwrap();
        let path = enriched_path(&home, "/usr/bin:/bin");
        assert!(path.starts_with("/usr/bin:/bin:"));
        assert!(path.contains(&home.join(".local/bin").to_string_lossy().to_string()));
        assert!(path.contains(&home.join(".bun/bin").to_string_lossy().to_string()));
        assert!(!path.contains(".opencode"));
        let _ = fs::remove_dir_all(home);
    }

    #[test]
    fn extracts_the_marked_path_and_ignores_shell_noise() {
        assert_eq!(super::extract_marked("noise\nMKa:b:cMK trailing", "MK"), Some("a:b:c".to_string()));
        assert_eq!(super::extract_marked("MKMK", "MK"), None);
        assert_eq!(super::extract_marked("no marker", "MK"), None);
    }

    #[test]
    fn merge_keeps_base_order_and_skips_duplicates() {
        assert_eq!(super::merge_paths("/usr/bin:/bin", "/bin:/opt/x:/usr/bin"), "/usr/bin:/bin:/opt/x");
    }

    #[test]
    fn does_not_duplicate_and_prefers_newest_nvm() {
        let home = temp_home("nvm");
        fs::create_dir_all(home.join(".local/bin")).unwrap();
        fs::create_dir_all(home.join(".nvm/versions/node/v20.1.0/bin")).unwrap();
        fs::create_dir_all(home.join(".nvm/versions/node/v22.4.0/bin")).unwrap();
        let local = home.join(".local/bin").to_string_lossy().to_string();
        let path = enriched_path(&home, &format!("{local}:/usr/bin"));
        assert_eq!(path.matches(&local).count(), 1);
        assert!(path.find("v22.4.0").unwrap() < path.find("v20.1.0").unwrap());
        let _ = fs::remove_dir_all(home);
    }
}
