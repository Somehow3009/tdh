import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { getTdswProductSpecifications } from "../services/tdswProductSpecifications";
import { tdswSpecificationsFromCostingProfiles } from "../services/tdswSpecificationsFromProfiles";
import frontendMockSpecifications from "../../shared/tdswFrontendMockSpecifications.json";
import {
  costingProfileMatchesSpecification,
  tdswSpecificationImageKey,
  tdswSpecificationLengthChoices,
  tdswSupportedTreatments,
  uniqueTdswSpecificationImages,
  uniqueTdswProductSpecifications,
} from "../../shared/tdswProductSpecifications";

test("specification products inherit the image assigned to their merged Profile group", async () => {
  const specifications = await getTdswProductSpecifications();
  const veneerProfiles = specifications.filter((profile) => profile.productCode.startsWith("INT_02."));

  assert.equal(veneerProfiles.length, 5);
  assert.ok(veneerProfiles.every((profile) => profile.imageCode === "INT_02.3"));
  assert.ok(veneerProfiles.every((profile) => profile.imageSrc === "/product-images/INT_02.3.png"));
});

test("separate product profile rows keep their own images and missing images remain unset", async () => {
  const specifications = await getTdswProductSpecifications();
  const ceilingProfiles = specifications.filter((profile) => profile.productName === "Ván trần");
  const missingImageProfile = specifications.find((profile) => profile.productCode === "INT_06.3");

  assert.deepEqual(ceilingProfiles.map((profile) => [profile.productCode, profile.imageCode]), [
    ["OUT_01.1", "OUT_01.1"],
    ["OUT_01.2", "OUT_01.2"],
  ]);
  assert.equal(missingImageProfile?.imageSrc, null);
});

test("profiles sharing a single embedded image use the same exact workbook image", async () => {
  const specifications = await getTdswProductSpecifications();
  const profiles = specifications.filter((profile) => profile.productCode.startsWith("OUT_02."));

  assert.deepEqual(profiles.map((profile) => profile.imageCode), ["OUT_02.1", "OUT_02.1"]);
  assert.ok(profiles.every((profile) => profile.productCategory === "OUTDOOR_WALL"));
  assert.ok(profiles.every((profile) => profile.imageSrc === "/product-images/OUT_02.1.png"));
});

test("profile choices group source rows by image while retaining distinct images", async () => {
  const specifications = await getTdswProductSpecifications();
  const flooringProfiles = specifications.filter((profile) => profile.productName === "Ván sàn kỹ thuật 02 lớp");
  const imageProfiles = uniqueTdswSpecificationImages(flooringProfiles);

  assert.deepEqual(imageProfiles.map(tdswSpecificationImageKey), ["INT_04.2", "INT_04.5", "INT_04.8", "INT_05.2"]);
  assert.equal(flooringProfiles.filter((profile) => profile.imageCode === "INT_04.8").length, 3);
});

test("product code options keep INT_04.7 selectable even though its reference image is INT_04.8", async () => {
  const specifications = await getTdswProductSpecifications();
  const flooringProfiles = specifications.filter((profile) => profile.productName === "Ván sàn kỹ thuật 02 lớp");
  const productCodeOptions = uniqueTdswProductSpecifications(flooringProfiles);
  const ashThermo = productCodeOptions.find((profile) => profile.productCode === "INT_04.7");

  assert.ok(ashThermo);
  assert.equal(ashThermo.imageCode, "INT_04.8");
  assert.ok(productCodeOptions.some((profile) => profile.productCode === "INT_04.8"));
});

test("treatment options follow source data and explicit costing mappings", async () => {
  const specifications = await getTdswProductSpecifications();
  const thermoS = specifications.find((profile) => profile.productCode === "OUT_03.1");
  const ordinaryInterior = specifications.find((profile) => profile.productCategory.startsWith("INDOOR_")
    && tdswSupportedTreatments(profile).length === 0);
  const confirmedOut011 = specifications.find((profile) => profile.productCode === "OUT_01.1");

  assert.ok(thermoS);
  assert.ok(ordinaryInterior);
  assert.ok(confirmedOut011);
  assert.deepEqual(tdswSupportedTreatments(thermoS), ["Thermo S"]);
  assert.deepEqual(tdswSupportedTreatments(ordinaryInterior), []);
  assert.deepEqual(tdswSupportedTreatments(confirmedOut011), ["Thermo S"]);
});

test("confirmed OUT_01.1 pricing profile applies only to its source 2–6 m range", async () => {
  const specifications = await getTdswProductSpecifications();
  const specification = specifications.find((profile) => profile.productCode === "OUT_01.1");
  assert.ok(specification);

  const profile = {
    profileCode: "WB-CFF5D2693ED1B05B",
    catalogProductCode: "TDS –OUT_01.1",
    thicknessMm: 9,
    widthMm: 92,
    lengthMm: null,
  };
  assert.equal(costingProfileMatchesSpecification(profile, specification), true);
  assert.equal(costingProfileMatchesSpecification({ ...profile, widthMm: 93 }, specification), false);
  assert.equal(costingProfileMatchesSpecification({
    ...profile,
    catalogProductCode: "OUT_01.2",
  }, specification), false);
  assert.equal(costingProfileMatchesSpecification(profile, {
    ...specification,
    lengthSpecification: "2.0 - 6.0 (bước nhảy 0.5 m)",
  }), false);
});

test("workbook-linked images resolve to assets bundled in the project", async () => {
  const specifications = await getTdswProductSpecifications();

  for (const specification of specifications) {
    if (!specification.imageSrc) continue;
    assert.ok(existsSync(path.resolve(process.cwd(), "public", specification.imageSrc.slice(1))), specification.imageSrc);
  }
});

test("frontend mockup specifications stay synchronized with the source workbook", async () => {
  assert.deepEqual(frontendMockSpecifications, await getTdswProductSpecifications());
});

test("costing profiles match only when catalog code and source dimensions agree", async () => {
  const specifications = await getTdswProductSpecifications();
  const specification = specifications.find((profile) => profile.productCode === "OUT_09.1");
  assert.ok(specification);

  assert.equal(costingProfileMatchesSpecification({
    profileCode: "costing-out-09",
    catalogProductCode: "OUT_09",
    thicknessMm: specification.thicknessMm,
    widthMm: specification.overallWidthMm,
    lengthMm: 2200,
  }, specification), true);
  assert.equal(costingProfileMatchesSpecification({
    profileCode: "costing-out-09",
    catalogProductCode: "OUT_09",
    thicknessMm: specification.thicknessMm,
    widthMm: (specification.overallWidthMm ?? 0) + 1,
    lengthMm: 2200,
  }, specification), false);
  assert.equal(costingProfileMatchesSpecification({
    profileCode: "costing-out-08",
    catalogProductCode: "OUT_08",
    thicknessMm: specification.thicknessMm,
    widthMm: specification.overallWidthMm,
    lengthMm: 2200,
  }, specification), false);
  assert.equal(costingProfileMatchesSpecification({
    profileCode: "costing-out-09",
    catalogProductCode: "OUT_09",
    thicknessMm: specification.thicknessMm,
    widthMm: specification.overallWidthMm,
    lengthMm: 2300,
  }, specification), false);
  assert.equal(costingProfileMatchesSpecification({
    profileCode: "costing-out-09",
    catalogProductCode: "OUT_09",
    thicknessMm: specification.thicknessMm,
    widthMm: specification.overallWidthMm,
    lengthMm: null,
  }, specification), false);
});

test("literal lengths are interpreted using the workbook's meter unit", async () => {
  const specifications = await getTdswProductSpecifications();
  const specification = specifications.find((profile) => profile.productCode === "INT_04.1");
  assert.ok(specification);

  assert.equal(costingProfileMatchesSpecification({
    profileCode: "costing-int-04",
    catalogProductCode: "INT_04.1",
    thicknessMm: specification.thicknessMm,
    widthMm: specification.overallWidthMm,
    lengthMm: 1500,
  }, specification), true);
  assert.equal(costingProfileMatchesSpecification({
    profileCode: "costing-int-04",
    catalogProductCode: "INT_04.1",
    thicknessMm: specification.thicknessMm,
    widthMm: specification.overallWidthMm,
    lengthMm: 500,
  }, specification), false);
});

test("workbook length ranges expand into individual stepped choices", async () => {
  const specifications = await getTdswProductSpecifications();
  const steppedRange = specifications.find((profile) => profile.productCode === "OUT_01.2");
  const literalList = specifications.find((profile) => profile.productCode === "INT_04.1");
  const deckingTile = specifications.find((profile) => profile.productCode === "OUT_11");

  assert.ok(steppedRange);
  assert.ok(literalList);
  assert.ok(deckingTile);
  assert.deepEqual(tdswSpecificationLengthChoices(steppedRange), [2000, 2200, 2400, 2600, 2800, 3000]);
  assert.deepEqual(tdswSpecificationLengthChoices(literalList), [1200, 1500, 1800]);
  assert.deepEqual(tdswSpecificationLengthChoices(deckingTile), [500]);
});

test("database profile specifications preserve exact dimensions and approved length-independent ranges", () => {
  const [engineerOak] = tdswSpecificationsFromCostingProfiles([{
    productCategory: "INDOOR_FLOORING",
    productName: "Sàn Engineer Oak",
    thicknessMm: 18,
    widthMm: 115,
    lengthMm: 1_500,
    woodSpecies: "OAK",
    sourceWorkbook: "2- Van san trong nha 1225.xlsx",
    sourceWorksheet: "Profile",
    sourceRow: 1,
    bomJson: JSON.stringify({ catalogProductCode: "INT_04.4" }),
  }]);
  assert.ok(engineerOak);
  assert.equal(engineerOak.finishLayer, "");
  assert.deepEqual(tdswSpecificationLengthChoices(engineerOak), [1_500]);

  const [outdoorWall] = tdswSpecificationsFromCostingProfiles([{
    productCategory: "OUTDOOR_WALL",
    productName: "Ván Thông Thermo S nguyên mặt rộng ghép dài",
    thicknessMm: 9,
    widthMm: 92,
    lengthMm: null,
    woodSpecies: "PINE",
    sourceWorkbook: "3- Van vach ngoai 1225.xlsx",
    sourceWorksheet: "Bảng tính_Không sơn",
    sourceRow: 5,
    bomJson: JSON.stringify({ catalogProductCode: "OUT_01.1" }),
  }]);
  assert.ok(outdoorWall);
  assert.deepEqual(tdswSpecificationLengthChoices(outdoorWall), [2_000, 3_000, 4_000, 5_000, 6_000]);
});

test("decking tile length values 300 and 500 are interpreted as millimeters", async () => {
  const specifications = await getTdswProductSpecifications();
  const profiles = specifications.filter((profile) => /^OUT_(?:11|12|13|14|15)$/.test(profile.productCode));

  assert.equal(profiles.length, 5);
  for (const specification of profiles) {
    const expectedLengthMm = Number(specification.lengthSpecification);
    assert.ok(expectedLengthMm === 300 || expectedLengthMm === 500);
    assert.equal(costingProfileMatchesSpecification({
      profileCode: `costing-${specification.productCode}`,
      catalogProductCode: specification.productCode,
      thicknessMm: specification.thicknessMm,
      widthMm: specification.overallWidthMm,
      lengthMm: expectedLengthMm,
    }, specification), true);
  }
});

