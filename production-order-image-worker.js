const { createProductionOrderPdf } = require("./production-order-document-pdf");
const { renderPdfPages } = require("./proposal-document-image");

process.once("message", async (order) => {
  try {
    const pages = await renderPdfPages(await createProductionOrderPdf(order));
    process.send({ pages: pages.map((page) => page.toString("base64")) }, () => process.exit(0));
  } catch (error) {
    process.send({ error: error.message }, () => process.exit(1));
  }
});
