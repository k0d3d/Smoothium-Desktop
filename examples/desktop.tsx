// Temporary compatibility shim: the running compositor was started with this
// path. Delete after the next login, when the session launcher starts the world
// from desktop/desktop.tsx. See desktop/README.md.
export { default } from "../desktop/desktop.js";
