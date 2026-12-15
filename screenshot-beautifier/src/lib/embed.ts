/**
 * @fileoverview Embed Mode & Parent Theme Bridge Re-Exports
 *
 * Exposes DistriDash's shared iframe integration helpers (`../../../shared/embed`)
 * inside DistriDash Screenshot Beautifier so components can detect `?embed=1` mode,
 * read the initial parent/URL theme, and subscribe to live parent theme changes
 * without coupling directly to relative workspace paths.
 */
export {
  getInitialEmbedTheme,
  isEmbedMode,
  subscribeToParentTheme,
  type EmbedTheme,
} from "../../../shared/embed";
