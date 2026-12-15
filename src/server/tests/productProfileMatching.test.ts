import assert from "node:assert/strict";
import test from "node:test";
import {
  normalizedFinishType,
  profileBoardStructure,
  profileConstructionVariant,
  profileCoreMaterial,
  profileDisplayName,
  profileThermalProcess,
  profileWoodSpecies,
  sameProductProfileFamily,
} from "../../shared/productProfileMatching";

const profile = {
  productCategory: "INDOOR_FLOORING",
  productName: "Sàn đế gỗ Thông Thermo + ván lạng Ash",
  structureType: null,
  woodSpecies: null,
  finishType: "FINISHED",
  thicknessMm: 15,
  sourceWorkbook: "2- Van san trong nha_R1.xlsx",
  bomJson: JSON.stringify({ componentRows: [{ values: ["", "Đế gỗ Thông Thermo D + H3"] }] }),
};

test("derives matching dropdown attributes from profile fields, workbook labels, and BOM", () => {
  assert.equal(profileWoodSpecies(profile), "ASH");
  assert.equal(profileBoardStructure(profile), "PROFILE_BASED");
  assert.equal(profileThermalProcess(profile), "THERMO_D");
  assert.equal(profileCoreMaterial(profile), "Đế gỗ Thông Thermo D + H3");
  assert.equal(normalizedFinishType("FINISHED_WITH_ACCESSORIES"), "FINISHED");
});

test("uses the catalog construction and displays workbook profiles with their actual dimensions", () => {
  const oak = {
    ...profile,
    productName: "Sàn Engineer Oak 18x145x1200mm",
    thicknessMm: 18,
    widthMm: 145,
    lengthMm: 1800,
    bomJson: JSON.stringify({ catalogProductDescription: "Sàn gỗ kỹ thuật Oak, cấu tạo 2 lớp." }),
  };
  assert.equal(profileBoardStructure(oak), "2_LAYER");
  assert.equal(profileDisplayName(oak), "Sàn Engineer Oak 18x145x1800mm");
});

test("does not infer layer count from thickness when the source does not specify construction", () => {
  assert.equal(profileBoardStructure({
    ...profile,
    productName: "Sàn Engineer Ash 18x115x1200mm",
    thicknessMm: 18,
    bomJson: null,
  }), "PROFILE_BASED");
});

test("pairs finish variants only when the selected product family and core match", () => {
  const unfinished = { ...profile, finishType: "NONE" };
  assert.equal(sameProductProfileFamily(profile, unfinished), true);
  assert.equal(sameProductProfileFamily(profile, { ...unfinished, productName: "Sàn ván lạng Ash Thermo S" }), false);
  assert.equal(sameProductProfileFamily(
    { ...profile, constructionVariant: "FULL_WIDTH" },
    { ...unfinished, constructionVariant: "SOLID_BOARD" },
  ), false);
  assert.equal(sameProductProfileFamily(profile, { ...unfinished, bomJson: JSON.stringify({
    componentRows: [{ values: ["", "Đế gỗ Cao su Thermo D + H3"] }],
  }) }), false);
  assert.equal(sameProductProfileFamily(
    { ...profile, productName: "Decking Ash", bomJson: null, thermalProcess: "THERMO_S" },
    { ...profile, productName: "Decking Ash", bomJson: null, thermalProcess: "THERMO_D" },
  ), false);
});

test("distinguishes full-width face, solid board and finger-jointed profiles using source BOM descriptions", () => {
  const base = { ...profile, productName: "Sàn Engineer Oak", bomJson: JSON.stringify({ catalogProductDescription: "" }) };
  assert.equal(profileConstructionVariant({ ...base, bomJson: JSON.stringify({ catalogProductDescription: "Ván nguyên mặt rộng" }) }), "FULL_WIDTH");
  assert.equal(profileConstructionVariant({ ...base, bomJson: JSON.stringify({ catalogProductDescription: "Nguyên mặt rộng ghép finger chiều dài" }) }), "FULL_WIDTH_FINGER");
  assert.equal(profileConstructionVariant({ ...base, bomJson: JSON.stringify({ componentRows: [{ values: ["", "Thanh gỗ nguyên thanh"] }] }) }), "SOLID_BOARD");
  assert.equal(profileConstructionVariant({ ...base, bomJson: JSON.stringify({ catalogProductDescription: "Ghép finger-joint" }) }), "FINGER_JOINT");
});
