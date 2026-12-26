// Example source file for `env-check --scan examples`:
// DATABASE_URL and PORT are documented in examples/.env.example,
// STRIPE_SECRET_KEY is read here but documented nowhere — that is
// exactly the gap --scan exists to catch.
export const databaseUrl = process.env.DATABASE_URL;
export const port = process.env.PORT;
export const stripeKey = process.env.STRIPE_SECRET_KEY;
