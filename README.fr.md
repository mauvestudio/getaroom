# getaroom

[🇬🇧 English](README.md) | 🇫🇷 **Français**

![Cover getaroom : un espace pour les projets de code et les agents IA persistants](docs/images/getaroom-cover.jpg)

![Open Space de getaroom avec les agents ROOM et les projets de développement](docs/images/open-space.png)

**Plus qu’une grille de terminaux.** Là où les lanceurs CLI gèrent des onglets locaux éphémères, **getaroom** est un client macOS natif pour le [protocole Paseo (ACP)](https://github.com/getpaseo/paseo). Il réunit deux univers dans un même espace :

- **PROJETS · développement assisté par IA :** Travaille sur ton Mac ou un hôte Paseo distant, avec l’état Git/GitHub, les diffs, commits, branches, synchronisation et pull requests directement dans la session.
- **ROOM · agents persistants :** Retrouve des coéquipiers IA vivants et animés, avec un rôle dédié et une mémoire continue au sein de leurs conversations Paseo. Ils restent disponibles au-delà d’un seul dépôt, avec tes agents Hermes sur Unraid aux côtés de tes projets locaux.

Relie plusieurs hôtes Paseo, reprends tes sessions, valide les demandes d’outils et choisis parmi les providers et modèles publiés par chaque hôte. Un hôte distant peut être joint sur ton propre réseau, y compris via Tailscale.

## Compatibilité Paseo et extensions Getaroom

Getaroom préserve les contrats du client, du SDK et du daemon Paseo pour les sessions, les providers, les approbations, l’état et les diffs Git, les commits locaux, les terminaux et les quotas d’utilisation. Les opérations d’un espace de travail passent par le SDK Paseo, vers l’espace sélectionné et le chemin exact de son dépôt ; Getaroom ne remplace pas le modèle de projets ou de sessions de Paseo.

Getaroom ajoute **ROOM**, un simulateur visuel d’agents IA persistants qui se déplacent dans deux espaces : **Severance Office** et **Monument Office**. On peut observer leur activité, les mettre en avant ou saisir un agent par le col pour le déplacer vers un autre poste. ROOM complète l’**Open Space** unifié sans modifier le protocole ni le fonctionnement natif de Paseo.

### ROOM · simulateur visuel d’agents IA

| Severance Office | Monument Office |
| --- | --- |
| ![ROOM dans Severance Office](docs/images/room-severance.png) | ![ROOM dans Monument Office](docs/images/room-monument.png) |


## Prérequis

- macOS 12 ou plus récent ; les builds actuels ciblent les Mac Apple Silicon.
- L’app Paseo installée : getaroom démarre le daemon local si besoin. Un daemon Paseo actif est nécessaire pour les projets locaux, ou un hôte Paseo distant joignable pour ROOM. L’adresse locale par défaut est `ws://127.0.0.1:6767/ws`.
- [Bun](https://bun.sh/) et Rust uniquement pour compiler le code source.

getaroom est un **client**. Les fournisseurs, modèles, espaces de travail, sessions et permissions viennent de Paseo ; aucune clé de modèle séparée ni fichier `.env` n’est nécessaire.

## Installer le DMG

1. Télécharge `getaroom-v*.dmg` depuis la page [Releases](https://github.com/mauvestudio/getaroom/releases) du projet.
2. Ouvre le DMG et glisse **getaroom.app** dans **Applications**. Le DMG contient aussi un `LISEZ-MOI.txt` (installation, premier lancement, dépannage).
3. Lance l’app : au premier lancement, fais un clic droit sur **getaroom** dans Applications, puis **Ouvrir**. Le **guide de démarrage** s’ouvre (voir ci-dessous).

Les builds sont signés en ad-hoc tant qu’aucun certificat Developer ID n’est configuré. Si Gatekeeper bloque un build dont tu as vérifié la provenance et le code source, exécute :

```sh
xattr -cr /Applications/getaroom.app
```

Au premier lancement, l’interface suit la langue du système : français sur un macOS en français, anglais autrement. Le choix peut ensuite être changé dans **Réglages → Interface & macOS → Langue**.

## Premiers pas

Au premier lancement, getaroom ouvre un **guide de démarrage** qui vérifie chaque étape en direct. On le rouvre à tout moment avec le bouton **?** en bas de la barre latérale → **Guide de démarrage**.

1. **Installer Paseo** ([paseo.sh/download](https://paseo.sh/download)) et l’ouvrir une fois. C’est le moteur qui fait tourner les agents ; getaroom le démarre ensuite tout seul.
2. **Brancher ses IA** : installer l’outil en ligne de commande de chaque IA (par exemple `claude` pour Claude Code, `codex` pour Codex) et s’y connecter une fois dans le Terminal avec son compte. Paseo les détecte automatiquement ; il n’y a rien à configurer dans getaroom. Voir la [liste des IA prises en charge](https://paseo.sh/docs/supported-providers/claude-code).
3. **Ajouter un projet** : un dossier du Mac (existant, nouveau ou cloné depuis GitHub), via l’icône dossier en bas de la barre latérale.
4. **Lancer une session** : choisir l’IA et le modèle sous la zone de saisie, écrire sa demande, puis valider les actions proposées par l’agent.
5. *(Facultatif)* **Robots de la Room** : ajouter un hôte Paseo distant (un autre ordinateur ou un serveur) dans **Réglages → Hôtes & Réseau**.

Repères : **Open Space** donne la vue d’ensemble, **Dev** les projets et leurs sessions, **Room** les robots. Les **catégories** de projets se créent avec **+ Catégorie** en haut de Dev, et un projet se range depuis son menu ⋮ ; il n’y en a aucune par défaut.

## Compiler localement

```sh
bun install
bun run check
bun run tauri:build
```

Le `.app` et le `.dmg` sont produits dans `src-tauri/target/release/bundle/`. En développement, le serveur passe par le script `dev` géré par Paseo.

## Données personnelles et sauvegarde

Les hôtes, tokens facultatifs, profils ROOM, références de projets et préférences UI sont conservés dans `~/Library/Application Support/paris.mauve.getaroom/`, avec des permissions de fichier restreintes. Les anciens hôtes et préférences WebView sont migrés au démarrage. Le dépôt ne contient que [`agents.example.json`](src/config/agents.example.json) et [`hosts.example.json`](src/config/hosts.example.json) ; les fichiers personnels sont ignorés par Git.

Dans **Réglages → Interface & macOS → Profil & synchronisation**, exporte ou importe `getaroom-profile.json`, choisis Fusionner ou Remplacer, ou indique un fichier JSON dans un dossier synchronisé. Les tokens sont exclus des exports par défaut. Paseo reste la source de vérité pour les répertoires de projets et les sessions ; le profil portable conserve leurs références.

## Licence

[MIT](LICENSE) © Mauve Studio.
