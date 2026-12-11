// Loads backend/.env.local (gitignored) before anything reads process.env.
try {
  process.loadEnvFile(".env.local");
} catch {
  // no local env file: use the process environment as it is
}
