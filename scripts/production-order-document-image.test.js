const assert = require("node:assert/strict");
const test = require("node:test");
const { renderProductionOrderPages } = require("../production-order-document-image");

test("renders a new production proposal into Zalo-sized JPEG pages", async () => {
  const pages = await renderProductionOrderPages({
    code: "SX-TEST-001",
    status: "approval-1",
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

test("renders the updated size table after fabric preparation", async () => {
  const pages = await renderProductionOrderPages({
    code: "SX-TEST-002",
    status: "reconcile",
    fabrics: [{ fabricCode: "VAI-01", washedMeters: 9.5 }],
    proposal: {
      productCode: "SP-002",
      fabricNorm: 1.2,
      sizeColumns: ["S"],
      technicalRows: [{ item: "VAI-01", requirement: "10", actual: "9.5", sizes: ["12"] }],
    },
  });

  assert.equal(pages.length, 2);
  for (const page of pages) {
    assert.equal(page.subarray(0, 2).toString("hex"), "ffd8");
    assert.ok(page.length <= 1024 * 1024);
  }
});
