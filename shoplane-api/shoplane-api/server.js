const { createApp } = require('./src/app');

const PORT = Number(process.env.PORT) || 3000;
const app = createApp();

app.listen(PORT, () => {
  console.log(`ShopLane API running at http://localhost:${PORT}`);
  console.log(`  Website:   http://localhost:${PORT}/`);
  console.log(`  API index: http://localhost:${PORT}/api`);
});
