/**
 * @module BrandKitPanel
 *
 * Role in app pipeline:
 *   Brand identity management panel rendered inside the left-rail "Brand" tab (`App.tsx`).
 *   Allows creators to maintain multiple local Brand Kits (`brandKits`), switch active profiles,
 *   upload and circularly crop an avatar (`AvatarCropModal`), edit display name / social handle /
 *   website metadata, toggle slide author header/footer chrome, and export/import JSON backups.
 *
 * Inputs / Outputs:
 *   - Reads `deck` and `brandKits` from `useCarouselStore`.
 *   - Mutates store via `selectBrandKit`, `createBrandKit`, `deleteBrandKit`, `updateActiveBrandKit`,
 *     and `restoreBackup`.
 *
 * Critical Invariants & Gotchas:
 *   - Deletion button is hidden whenever `brandKits.length <= 1` so the store always keeps a
 *     valid fallback Brand Kit (`brandKits[0]!`).
 *   - Both hidden `<input type="file">` controls clear `e.target.value = ''` post-change so
 *     re-uploading the same file triggers `onChange` cleanly.
 *   - Avatar uploads first pass through `AvatarCropModal` (`rawAvatarToCrop`) to normalize any
 *     uploaded aspect ratio into a crisp 256×256 circular transparent Base64 PNG.
 */

import { Download, Plus, Trash2, Upload, User } from 'lucide-react';
import { useRef, useState } from 'react';
import { fileToBase64DataUrl, parseBackupJson, serializeBackupJson } from '../../state/persistence';
import { useCarouselStore } from '../../state/store';
import { triggerBrowserDownload } from '../../engine/exporter';
import { AvatarCropModal } from './AvatarCropModal';

/**
 * Brand identity & multi-kit switcher panel persisted locally via IndexedDB.
 */
export function BrandKitPanel() {
  const deck = useCarouselStore((s) => s.deck);
  const brandKits = useCarouselStore((s) => s.brandKits);
  const selectBrandKit = useCarouselStore((s) => s.selectBrandKit);
  const createBrandKit = useCarouselStore((s) => s.createBrandKit);
  const deleteBrandKit = useCarouselStore((s) => s.deleteBrandKit);
  const updateActiveBrandKit = useCarouselStore((s) => s.updateActiveBrandKit);
  const restoreBackup = useCarouselStore((s) => s.restoreBackup);

  // Store guarantees >= 1 BrandKit; fallback protects against stale `deck.brandKitId`.
  const activeKit = brandKits.find((k) => k.id === deck.brandKitId) ?? brandKits[0]!;
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const kitJsonInputRef = useRef<HTMLInputElement | null>(null);
  // Holds raw Base64 image data while `AvatarCropModal` is open; `null` closes the cropper.
  const [rawAvatarToCrop, setRawAvatarToCrop] = useState<string | null>(null);

  /** Reads the selected avatar image into a Base64 data URL and opens the circular crop modal. */
  const handleAvatarSelected = async (file: File | undefined) => {
    if (!file) return;
    const base64 = await fileToBase64DataUrl(file);
    setRawAvatarToCrop(base64);
  };

  /** Exports current deck + all saved brand kits into a portable `.json` backup download. */
  const handleExportKitJson = () => {
    const json = serializeBackupJson(deck, brandKits);
    triggerBrowserDownload(
      new Blob([json], { type: 'application/json' }),
      'carousel-brand-kits.json'
    );
  };

  /** Imports and validates a studio `.json` backup file, restoring deck & brand kits on success. */
  const handleImportKitJson = async (file: File | undefined) => {
    if (!file) return;
    const parsed = parseBackupJson(await file.text());
    if (parsed) restoreBackup(parsed.deck, parsed.brandKits);
  };

  return (
    <div className="space-y-3 border-b pb-3" style={{ borderColor: 'var(--border-hairline)' }}>
      {/* Multi-Profile Kit Switcher */}
      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
            Brand Kits (Local)
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => createBrandKit()}
              title="Create new brand profile"
              className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-semibold"
              style={{ backgroundColor: 'var(--surface-raised)', color: 'var(--accent-primary)' }}
            >
              <Plus className="h-3 w-3" /> New Kit
            </button>
            {brandKits.length > 1 && (
              <button
                type="button"
                aria-label="Delete current brand kit"
                onClick={() => deleteBrandKit(activeKit.id)}
                className="rounded p-1 text-rose-400 hover:bg-rose-500/10"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        <select
          aria-label="Active Brand Kit"
          value={activeKit.id}
          onChange={(e) => selectBrandKit(e.target.value)}
          className="studio-focus h-8 w-full rounded-lg px-2 text-xs"
          style={{
            backgroundColor: 'var(--surface-canvas)',
            border: '1px solid var(--border-strong)',
          }}
        >
          {brandKits.map((k) => (
            <option key={k.id} value={k.id}>
              {k.name}
            </option>
          ))}
        </select>
      </div>

      {/* Avatar Upload & Crop + Display Name */}
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={() => avatarInputRef.current?.click()}
          title="Upload & crop avatar locally (Base64)"
          className="studio-focus relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full"
          style={{
            backgroundColor: 'var(--surface-canvas)',
            border: '1px solid var(--border-strong)',
          }}
        >
          {activeKit.avatarDataUrl ? (
            <img
              src={activeKit.avatarDataUrl}
              alt="Brand avatar"
              className="h-full w-full object-cover"
            />
          ) : (
            <User className="h-5 w-5" style={{ color: 'var(--text-secondary)' }} />
          )}
        </button>
        {/* Reset input value after reading so re-cropping the same image file triggers onChange */}
        <input
          id="brand-avatar-file"
          name="brand-avatar-file"
          ref={avatarInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            void handleAvatarSelected(e.target.files?.[0]);
            e.target.value = '';
          }}
        />

        <div className="min-w-0 flex-1 space-y-1">
          <input
            type="text"
            aria-label="Brand kit profile name"
            value={activeKit.name}
            onChange={(e) => updateActiveBrandKit({ name: e.target.value })}
            placeholder="Kit Name"
            className="studio-focus h-7 w-full rounded px-2 text-[11px] font-semibold"
            style={{
              backgroundColor: 'var(--surface-canvas)',
              border: '1px solid var(--border-hairline)',
            }}
          />
          <div className="flex gap-2 text-[10px]">
            <button
              type="button"
              onClick={() => avatarInputRef.current?.click()}
              className="underline"
              style={{ color: 'var(--accent-primary)' }}
            >
              Upload Avatar
            </button>
            {activeKit.avatarDataUrl && (
              <button
                type="button"
                onClick={() => updateActiveBrandKit({ avatarDataUrl: null })}
                className="text-rose-400 underline"
              >
                Remove
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Display Name / Handle / Website / Bio */}
      <div className="grid grid-cols-2 gap-1.5 text-[11px]">
        <input
          id="brand-display-name"
          name="brand-display-name"
          type="text"
          aria-label="Display name"
          value={activeKit.displayName}
          onChange={(e) => updateActiveBrandKit({ displayName: e.target.value })}
          placeholder="Your Display Name"
          className="studio-focus h-7 rounded px-2 text-[11px]"
          style={{
            backgroundColor: 'var(--surface-canvas)',
            border: '1px solid var(--border-hairline)',
          }}
        />
        <input
          id="brand-handle"
          name="brand-handle"
          type="text"
          aria-label="Social handle"
          value={activeKit.handle}
          onChange={(e) => updateActiveBrandKit({ handle: e.target.value })}
          placeholder="@yourhandle"
          className="studio-focus h-7 rounded px-2 text-[11px]"
          style={{
            backgroundColor: 'var(--surface-canvas)',
            border: '1px solid var(--border-hairline)',
          }}
        />
        <input
          id="brand-website"
          name="brand-website"
          type="text"
          aria-label="Website domain"
          value={activeKit.website}
          onChange={(e) => updateActiveBrandKit({ website: e.target.value })}
          placeholder="yourdomain.com"
          className="studio-focus col-span-2 h-7 rounded px-2 text-[11px]"
          style={{
            backgroundColor: 'var(--surface-canvas)',
            border: '1px solid var(--border-hairline)',
          }}
        />
      </div>

      <div className="flex items-center justify-between gap-2 text-[11px]">
        <label className="flex items-center gap-1.5">
          <input
            id="brand-show-header"
            name="brand-show-header"
            type="checkbox"
            checked={activeKit.showAuthorHeader}
            onChange={(e) => updateActiveBrandKit({ showAuthorHeader: e.target.checked })}
          />
          <span style={{ color: 'var(--text-secondary)' }}>Header</span>
        </label>
        <label className="flex items-center gap-1.5">
          <input
            id="brand-show-footer"
            name="brand-show-footer"
            type="checkbox"
            checked={activeKit.showAuthorFooter}
            onChange={(e) => updateActiveBrandKit({ showAuthorFooter: e.target.checked })}
          />
          <span style={{ color: 'var(--text-secondary)' }}>Footer</span>
        </label>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleExportKitJson}
            title="Export Brand Kits & Deck (.json)"
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px]"
            style={{ backgroundColor: 'var(--surface-raised)' }}
          >
            <Download className="h-3 w-3" /> .json
          </button>
          <button
            type="button"
            onClick={() => kitJsonInputRef.current?.click()}
            title="Import Brand Kits & Deck (.json)"
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px]"
            style={{ backgroundColor: 'var(--surface-raised)' }}
          >
            <Upload className="h-3 w-3" />
          </button>
          <input
            id="brand-kit-json-file"
            name="brand-kit-json-file"
            ref={kitJsonInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              void handleImportKitJson(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>
      </div>

      <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
        Saved locally via IndexedDB.{' '}
        <a
          href="https://distridash.com/?utm_source=tools&utm_medium=brand_kit_sync&utm_campaign=carousel_maker"
          target="_blank"
          rel="noopener noreferrer"
          className="underline"
          style={{ color: 'var(--accent-primary)' }}
        >
          Sync Brand Kits &amp; client review links on DistriDash →
        </a>
      </p>

      {/* Circular 256px PNG avatar cropper triggered whenever `rawAvatarToCrop` is non-null */}
      <AvatarCropModal
        sourceDataUrl={rawAvatarToCrop}
        onCancel={() => setRawAvatarToCrop(null)}
        onSaveCropped={(cropped) => {
          updateActiveBrandKit({ avatarDataUrl: cropped });
          setRawAvatarToCrop(null);
        }}
      />
    </div>
  );
}
