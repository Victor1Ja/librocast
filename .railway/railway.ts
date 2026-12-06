import { bucket, defineRailway, github, postgres, preserve, project, ref, service } from "railway/iac";

// Everything is created in the deploying user's own Railway project (ADR 0007).
export default defineRailway(() => {
  const db = postgres("postgres");
  const media = bucket("media", { region: "ams" });

  const shared = {
    // Railway resolves the reference, so a custom domain only needs changing here.
    LIBROCAST_BASE_URL: "https://${{web.RAILWAY_PUBLIC_DOMAIN}}",
    AUTH_SECRET: preserve(),
    DATABASE_URL: db.env.DATABASE_URL,
    S3_ENDPOINT: ref(media, "ENDPOINT"),
    S3_REGION: ref(media, "REGION"),
    S3_BUCKET: ref(media, "BUCKET"),
    S3_ACCESS_KEY_ID: ref(media, "ACCESS_KEY_ID"),
    S3_SECRET_ACCESS_KEY: ref(media, "SECRET_ACCESS_KEY"),
    S3_FORCE_PATH_STYLE: "false",
    RAILPACK_NODE_VERSION: "22",
  };

  // Both services deploy every push to main; a fork puts its own repository here.
  const source = github("Victor1Ja/librocast", { branch: "main" });
  // Pushes that only touch docs, project memory, tests or this file change nothing that runs,
  // so they skip the deploy (gitignore syntax: everything, minus these).
  const watchPatterns = [
    "**",
    "!/project-memory/**",
    "!/docs/**",
    "!/*.md",
    "!/LICENSE",
    "!/tests/**",
    "!/eval/**",
    "!/.railway/**",
    "!/.github/**",
    "!/ios/**",
    "!/scripts/lint-docs.js",
  ];

  const web = service("web", {
    source,
    build: { buildCommand: "npm run build", watchPatterns },
    start: "npm start",
    healthcheck: "/api/health",
    env: {
      ...shared,
      ADMIN_USERNAME: preserve(),
      ADMIN_PASSWORD: preserve(),
      // The tutor call's token is minted while the app waits, so the web service needs the
      // key too; a reference keeps one value, set once on the worker.
      ELEVENLABS_API_KEY: "${{worker.ELEVENLABS_API_KEY}}",
      // The tutor's book search runs while the call waits; one value, set on the worker.
      VOYAGE_API_KEY: "${{worker.VOYAGE_API_KEY}}",
    },
  });

  const worker = service("worker", {
    source,
    // tsx runs the worker from source; skip the Next.js build.
    build: { buildCommand: "npm run typecheck", watchPatterns },
    start: "npm run worker",
    env: {
      ...shared,
      RAILPACK_DEPLOY_APT_PACKAGES: "ffmpeg",
      // After SIGTERM a deploy waits this long before SIGKILL, so a chapter being voiced can
      // finish instead of being retried by the new deployment.
      RAILWAY_DEPLOYMENT_DRAINING_SECONDS: "900",
      ANTHROPIC_API_KEY: preserve(),
      ELEVENLABS_API_KEY: preserve(),
      VOYAGE_API_KEY: preserve(),
    },
  });

  return project("librocast", {
    resources: [db, media, web, worker],
  });
});
