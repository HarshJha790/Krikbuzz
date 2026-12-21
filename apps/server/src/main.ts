import { createApp } from "./app";
const { app } = await createApp();
console.log(await app.listen({ host: "0.0.0.0", port: Number(process.env.PORT || 3000) }));
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => app.close());
