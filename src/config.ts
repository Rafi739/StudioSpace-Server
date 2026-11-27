function configuredOrigin(name: string, fallback: string): string {
  const value = process.env[name];
  if (process.env.NODE_ENV === "production" && !value) {
    throw new Error(`${name} must be set in production.`);
  }

  let url: URL;
  try {
    url = new URL(value ?? fallback);
  } catch {
    throw new Error(`${name} must be a valid HTTP(S) origin.`);
  }

  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new Error(`${name} must be an HTTP(S) origin without a path.`);
  }
  return url.origin;
}

export const betterAuthBaseURL = configuredOrigin(
  "BETTER_AUTH_URL",
  `http://localhost:${process.env.PORT ?? "4000"}`,
);
export const clientOrigin = configuredOrigin("CLIENT_URL", "http://localhost:3000");
