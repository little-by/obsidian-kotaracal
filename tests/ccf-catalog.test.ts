import assert from "node:assert/strict";
import { test } from "node:test";
import catalog from "../src/ccf-catalog.json";

test("CCF 7th edition includes each A/B/C section and preserves cross-listed journals", () => {
  assert.equal(catalog.edition, "2026-04-09");
  assert.equal(new URL(catalog.source).hostname, "www.ccf.org.cn");
  // Counts from each section of the corrected PDF, including cross-listings.
  const expected = {
    "计算机体系结构/并行与分布计算/存储系统": [6, 10, 12, 11, 26, 30],
    "计算机网络": [3, 6, 12, 4, 10, 20],
    "网络与信息安全": [3, 5, 9, 6, 11, 29],
    "软件工程/系统软件/程序设计语言": [4, 12, 9, 10, 20, 27],
    "数据库/数据挖掘/内容检索": [4, 14, 16, 5, 13, 13],
    "计算机科学理论": [3, 13, 12, 5, 10, 10],
    "计算机图形学与多媒体": [4, 9, 15, 4, 14, 17],
    "人工智能": [4, 21, 39, 7, 14, 22],
    "人机交互与普适计算": [2, 8, 5, 4, 7, 15],
    "交叉/综合/新兴": [4, 15, 16, 2, 7, 13],
  };
  for (const [area, counts] of Object.entries(expected)) {
    const rows = catalog.venues.filter(v => v.area === area || v.otherAreas?.includes(area));
    const sections = ["journal-A", "journal-B", "journal-C", "conference-A", "conference-B", "conference-C"];
    assert.deepEqual(sections.map(key => rows.filter(v => v.kind + "-" + v.rank === key).length), counts, area);
  }
  assert.equal(catalog.venues.length, 677);
  assert.equal(catalog.venues.filter(v => v.kind === "conference").length, 386);
  const rankC = catalog.venues.filter(v => v.rank === "C");
  assert.equal(rankC.filter(v => v.kind === "conference").length, 196);
  assert.equal(rankC.filter(v => v.kind === "journal").length, 143);
  assert.deepEqual(catalog.venues.filter(v => v.otherAreas).map(v => v.short).sort(), ["DKE", "IJIS", "IPL", "TOMM"]);
});

test("CCF venue identifiers disambiguate identical abbreviations", () => {
  const ids = new Set<string>();
  for (const v of catalog.venues) {
    assert.match(v.id, v.kind === "conference" ? /^conf\/[\w-]+$/ : /^journals\/[\w-]+$/);
    assert.ok(!ids.has(v.id.toLowerCase()), v.id);
    ids.add(v.id.toLowerCase());
    assert.ok(v.short.trim() && v.name.trim());
    assert.equal(new URL(v.url).protocol, "https:");
  }
  assert.deepEqual(catalog.venues.filter(v => v.short === "FSE").map(v => v.id).sort(), ["conf/fse", "conf/sigsoft"]);
  assert.deepEqual(catalog.venues.filter(v => v.short === "SEC").map(v => v.id).sort(), ["conf/ieeesec", "conf/sec"]);
  assert.equal(catalog.venues.find(v => v.short === "AsiaCCS")?.id, "conf/asiaccs");
  assert.equal(catalog.venues.find(v => v.short === "SIGSPATIAL")?.id, "conf/gis");
  assert.equal(catalog.venues.find(v => v.short === "PR")?.id, "journals/pr");
});
