const { test } = require("node:test");
const assert = require("node:assert/strict");
const { buildHolidayDefs, easterSunday, normalizeHolidayRegion } = require("../server/lib/holidays");

const dates = (region, year) => Object.fromEntries(buildHolidayDefs(region, year).map((h) => [h.title, h.startDate]));

test("Easter Sunday", () => {
    assert.equal(easterSunday(2026).toDateString(), "Sun Apr 05 2026");
    assert.equal(easterSunday(2027).toDateString(), "Sun Mar 28 2027");
});

test("US observed dates, including New Year's on a Saturday", () => {
    assert.equal(dates("US", 2026)["Independence Day"], "2026-07-03");
    assert.equal(dates("US", 2026)["Thanksgiving Day"], "2026-11-26");
    assert.equal(dates("US", 2022)["New Year's Day"], "2021-12-31"); // was "2022-01-00" before the rewrite
});

test("UK substitute days", () => {
    assert.equal(dates("GB", 2026)["Boxing Day"], "2026-12-28");
    assert.equal(dates("GB", 2027)["Christmas Day"], "2027-12-27");
    assert.equal(dates("GB", 2027)["Boxing Day"], "2027-12-28");
    assert.equal(dates("GB", 2022)["Christmas Day"], "2022-12-27");
    assert.equal(dates("GB", 2022)["Boxing Day"], "2022-12-26");
});

test("Canada", () => {
    assert.equal(dates("CA", 2026)["Victoria Day"], "2026-05-18");
    assert.equal(dates("CA", 2026)["Thanksgiving"], "2026-10-12");
});

test("region normalization", () => {
    assert.equal(normalizeHolidayRegion("gb"), "GB");
    assert.equal(normalizeHolidayRegion("none"), "none");
    assert.equal(normalizeHolidayRegion("xx"), "US");
});
