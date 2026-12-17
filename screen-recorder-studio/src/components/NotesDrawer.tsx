/**
 * @module components/NotesDrawer
 *
 * Timestamp-linked Markdown Notes panel persisted locally per project in `StudioProject.timeline.notes`
 * (full 3,000-entry undo/redo support). Users can pin demo talking points to exact timestamps, click
 * timestamp chips to jump straight to that playhead moment, edit Markdown inline, and copy chapter
 * show notes cleanly for YouTube / X / Reddit descriptions.
 */
import { useEffect, useRef, useState } from "react";
import { Copy, FileText, Plus, Trash2, X } from "lucide-react";
import type { StudioNote } from "../schema/project";
import { formatTimeLabel } from "./timeline/PlayheadRuler";

interface NotesDrawerProps {
  open: boolean;
  notes: readonly StudioNote[];
  playheadMs: number;
  onClose: () => void;
  onJumpToTimestamp: (ms: number) => void;
  onSaveNote: (timestampMs: number, markdown: string, noteId?: string) => void;
  onDeleteNote: (noteId: string) => void;
  onNotify: (message: string) => void;
}

/** Formats sorted timeline notes into timestamped Markdown chapter headings for `.md` download. */
export function formatNotesAsMarkdownChapters(notes: readonly StudioNote[]): string {
  const sorted = notes.slice().sort((a, b) => a.timestampMs - b.timestampMs);
  return sorted
    .map((n) => `${formatTimeLabel(n.timestampMs)} - ${n.markdown.trim()}`)
    .join("\n");
}

/** Slide-out drawer for capturing, jumping to, and exporting timestamped Markdown studio notes. */
export function NotesDrawer({
  open,
  notes,
  playheadMs,
  onClose,
  onJumpToTimestamp,
  onSaveNote,
  onDeleteNote,
  onNotify,
}: NotesDrawerProps) {
  const [draftText, setDraftText] = useState("");

  if (!open) return null;

  const sortedNotes = notes.slice().sort((a, b) => a.timestampMs - b.timestampMs);

  const handleAdd = () => {
    const clean = draftText.trim();
    if (!clean) return;
    onSaveNote(Math.round(playheadMs), clean);
    setDraftText("");
  };

  const handleCopyChapters = async () => {
    const md = formatNotesAsMarkdownChapters(notes);
    if (!md) return;
    try {
      await navigator.clipboard.writeText(md);
      onNotify("Copied timestamped Markdown chapters to clipboard.");
    } catch {
      onNotify("Could not access clipboard.");
    }
  };

  return (
    <aside
      aria-label="Timestamped project notes"
      className="rs-panel rs-squircle my-2.5 mr-3 flex w-72 shrink-0 flex-col overflow-hidden rounded-[22px]"
    >
      <header
        className="flex min-h-12 shrink-0 items-center justify-between gap-2 border-b px-3.5 py-2"
        style={{ borderColor: "var(--rs-border-soft)" }}
      >
        <div className="flex items-center gap-1.5 text-xs font-semibold">
          <FileText size={14} className="text-indigo-400" />
          <span>Timestamped Notes</span>
        </div>
        <div className="flex items-center gap-1">
          {notes.length > 0 && (
            <button
              type="button"
              onClick={() => void handleCopyChapters()}
              title="Copy as YouTube/Markdown chapters"
              className="rs-icon-btn h-7 w-7"
            >
              <Copy size={12.5} />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close notes drawer"
            className="rs-icon-btn h-7 w-7"
          >
            <X size={13} />
          </button>
        </div>
      </header>

      {/* Add Note Form */}
      <div className="border-b p-3 space-y-2" style={{ borderColor: "var(--rs-border-soft)" }}>
        <textarea
          value={draftText}
          onChange={(e) => setDraftText(e.target.value)}
          rows={2}
          placeholder={`Add note at ${formatTimeLabel(playheadMs)}...`}
          className="rs-well w-full resize-none rounded-lg px-2.5 py-2 text-xs outline-none"
        />
        <button
          type="button"
          onClick={handleAdd}
          disabled={!draftText.trim()}
          className="rs-btn-primary w-full justify-center py-1.5 text-xs disabled:opacity-45"
        >
          <Plus size={13} />
          <span>Pin at {formatTimeLabel(playheadMs)}</span>
        </button>
      </div>

      {/* Saved Notes List */}
      <div className="flex-1 space-y-2 overflow-y-auto p-3 text-xs">
        {sortedNotes.length === 0 ? (
          <p className="text-center text-[11px] leading-relaxed" style={{ color: "var(--rs-ink-3)" }}>
            Pin talking points, cut reminders, or YouTube chapter timestamps right to the timeline.
          </p>
        ) : (
          sortedNotes.map((note) => (
            <div key={note.id} className="rs-well rounded-xl p-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onJumpToTimestamp(note.timestampMs)}
                  className="rounded px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums"
                  style={{
                    background: "var(--rs-accent-soft)",
                    color: "var(--rs-accent-text)",
                  }}
                >
                  {formatTimeLabel(note.timestampMs)}
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteNote(note.id)}
                  title="Delete note"
                  className="opacity-65 hover:opacity-100"
                >
                  <Trash2 size={12} />
                </button>
              </div>
              <NoteMarkdownEditor note={note} onSaveNote={onSaveNote} />
            </div>
          ))
        )}
      </div>
    </aside>
  );
}

/** Commits note edits on blur (or unmount) rather than every keystroke so Undo steps stay coarse and usable. */
function NoteMarkdownEditor({
  note,
  onSaveNote,
}: {
  note: StudioNote;
  onSaveNote: (timestampMs: number, markdown: string, noteId?: string) => void;
}) {
  const [draft, setDraft] = useState(note.markdown);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const savedRef = useRef(note.markdown);
  savedRef.current = note.markdown;
  const metaRef = useRef({ noteId: note.id, timestampMs: note.timestampMs, onSaveNote });
  metaRef.current = { noteId: note.id, timestampMs: note.timestampMs, onSaveNote };

  useEffect(() => {
    setDraft(note.markdown);
  }, [note.id, note.markdown]);

  useEffect(
    () => () => {
      if (draftRef.current !== savedRef.current) {
        const m = metaRef.current;
        m.onSaveNote(m.timestampMs, draftRef.current, m.noteId);
      }
    },
    []
  );

  const commitIfChanged = () => {
    if (draftRef.current !== savedRef.current) {
      onSaveNote(note.timestampMs, draftRef.current, note.id);
    }
  };

  return (
    <textarea
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commitIfChanged}
      rows={2}
      aria-label="Edit timestamped note"
      className="w-full resize-none bg-transparent text-[11.5px] leading-relaxed outline-none"
    />
  );
}
