const assert = require("node:assert/strict");
const test = require("node:test");
const { renderProductionOrderPages } = require("../production-order-document-image");

test("renders a new production proposal into Zalo-sized JPEG pages", async () => {
  const pages = await renderProductionOrderPages({
    code: "SX-TEST-001",
    proposal: {
      date: "2026-12-02",
      productCode: "SP-001",
      productName: "Sản phẩm thử nghiệm",
      reason: "Đề xuất sản xuất",
      quantity: 10,
      fabricNorm: 1.2,
      sampleStatus: "Có",
      patternStatus: "Có",
      imageStatus: "Có",
      sampleSize: "M",
      signatureName: "Người lập",
      sizeColumns: ["S", "M"],
      technicalRows: [{ color: "Đỏ", sizes: ["4", "6"] }],
    },
  });

  assert.equal(pages.length, 2);
  for (const page of pages) {
    assert.equal(page.subarray(0, 2).toString("hex"), "ffd8");
    assert.ok(page.length <= 1024 * 1024);
  }
});
