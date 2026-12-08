import { config } from "./config.js";
import { openDatabase } from "./db.js";
import { seed } from "./seed.js";
import { createApp } from "./app.js";

const db = await openDatabase(config);
await seed(db, config);
const server = createApp(db, config).listen(config.port, () =>
  console.log("Yume API listening on port " + config.port),
);
function stop() {
  server.close(async () => {
    await db.close();
    process.exit(0);
  });
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
