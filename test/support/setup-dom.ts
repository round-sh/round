// Registers @testing-library/jest-dom matchers (toBeInTheDocument, etc.) on
// Vitest's expect. Safe to load in every environment — it only extends expect;
// the matchers touch the DOM lazily, so the node-environment db specs are
// unaffected. Component specs opt into the DOM with a top-of-file pragma:
//   // @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
