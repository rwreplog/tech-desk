/**
 * Data layer: every sheet in kanban.xlsx has an *Ops object in its own module.
 * Callers import from here so module boundaries inside db/ can move freely.
 */
module.exports = {
    ...require("./migrations"),
    ...require("./cards"),
    ...require("./desk-files"),
    ...require("./saved-links"),
    ...require("./music"),
    ...require("./calendar"),
    ...require("./habits"),
    ...require("./quick-wins"),
    ...require("./templates"),
    ...require("./activity-log"),
    ...require("./profile"),
    ...require("./recurring"),
    ...require("./week-plans")
};
