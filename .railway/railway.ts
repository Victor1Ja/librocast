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

  const web = service("web", {
    source,
    build: "npm run build",
    start: "npm start",
    healthcheck: "/api/health",
    env: {
      ...shared,
      ADMIN_USERNAME: preserve(),
      ADMIN_PASSWORD: preserve(),
    },
  });

  const worker = service("worker", {
    source,
    // tsx runs the worker from source; skip the Next.js build.
    build: "npm run typecheck",
    start: "npm run worker",
    env: {
      ...shared,
      RAILPACK_DEPLOY_APT_PACKAGES: "ffmpeg",
      ANTHROPIC_API_KEY: preserve(),
      ELEVENLABS_API_KEY: preserve(),
    },
  });

  return project("librocast", {
    resources: [db, media, web, worker],
  });
});
