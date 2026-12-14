import { useEffect } from 'react';
import { X } from 'lucide-react';

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUT_GROUPS = [
  {
    title: 'Fast Data Entry',
    items: [
      { keys: 'Enter / Tab', desc: 'Save current cell and move to next cell' },
      { keys: 'Backspace', desc: 'Delete character; when cell is empty, jump to previous cell' },
      { keys: 'Shift + Enter / Shift + Tab', desc: 'Move back to previous cell immediately' },
      { keys: '↑ / ↓', desc: 'Move to previous or next row (same column)' },
      { keys: '← / →', desc: 'Jump to previous or next cell when cursor is at edge' },
      { keys: 'Ctrl + G', desc: 'Jump directly to a specific row number' },
    ],
  },
  {
    title: 'Echo Check & Review',
    items: [
      { keys: 'Space', desc: 'Play or pause sequential echo check' },
      { keys: '← / →', desc: 'Step backward or forward one item' },
      { keys: 'E', desc: 'Pause and edit the currently highlighted value' },
    ],
  },
  {
    title: 'Workspace & Export',
    items: [
      { keys: 'Ctrl + Z', desc: 'Undo last edit (cell, added row, or setup change)' },
      { keys: 'Ctrl + Shift + Z / Ctrl + Y', desc: 'Redo last undone edit' },
      { keys: 'Ctrl + D', desc: 'Download CSV immediately' },
      { keys: 'Ctrl + E', desc: 'Switch between Fast Entry and Echo Check' },
      { keys: 'Ctrl + Shift + G', desc: 'Open Full Sheet grid view' },
      { keys: 'Ctrl + Shift + L', desc: 'Lock workspace immediately (require password)' },
      { keys: 'Ctrl + L', desc: 'Toggle Light / Dark theme' },
      { keys: 'Ctrl + / or ?', desc: 'Open this keyboard shortcut guide' },
    ],
  },
];

export function ShortcutsModal({ open, onClose }: ShortcutsModalProps) {
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortcuts-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 id="shortcuts-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Keyboard Shortcuts
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-6 max-h-[75vh] overflow-y-auto">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.title}>
              <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-3">
                {group.title}
              </h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                {group.items.map((item) => (
                  <div
                    key={item.keys}
                    className="flex items-center justify-between gap-4 px-4 py-2.5 text-sm"
                  >
                    <span className="text-slate-700 dark:text-slate-300">{item.desc}</span>
                    <kbd className="font-mono text-xs px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 whitespace-nowrap shrink-0">
                      {item.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
