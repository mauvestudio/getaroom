// Langage Prism d'un bloc de code (```php, ```mysql…) : alias courants ramenés au nom de la grammaire Prism.
// Fonction pure, testée.

const ALIASES: Record<string, string> = {
  // SQL et ses dialectes (MySQL, MariaDB, SQLite, PostgreSQL) : grammaire SQL commune.
  mysql: "sql",
  mariadb: "sql",
  sqlite: "sql",
  sqlite3: "sql",
  pgsql: "sql",
  postgres: "sql",
  postgresql: "sql",
  psql: "sql",
  // PHP
  php3: "php",
  php4: "php",
  php5: "php",
  php7: "php",
  php8: "php",
  phtml: "php",
  "php-template": "php",
  // Serveur web
  htaccess: "apacheconf",
  apache: "apacheconf",
  // Courants
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  ts: "typescript",
  sh: "bash",
  shell: "bash",
  zsh: "bash",
  console: "bash",
  yml: "yaml",
  py: "python",
  html: "markup",
  xml: "markup",
  svg: "markup",
  md: "markdown",
  rs: "rust",
  golang: "go",
};

export function resolveCodeLanguage(language?: string | null): string {
  const lang = (language || "").toLowerCase().trim();
  return ALIASES[lang] ?? lang;
}
