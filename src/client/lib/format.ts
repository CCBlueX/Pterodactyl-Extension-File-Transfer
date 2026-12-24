import type { Transfer } from '../api';

export function formatBytes(bytes: number): string {
    const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
    let value = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
    let unit = 0;

    while (value >= 1024 && unit < units.length - 1) {
        value /= 1024;
        unit++;
    }

    return `${unit === 0 ? value : value.toFixed(1)} ${units[unit]}`;
}

export function formatDuration(seconds: number): string {
    const total = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;

    if (total < 60) return `${total}s`;
    if (total < 3600) return `${Math.floor(total / 60)}m ${total % 60}s`;

    return `${Math.floor(total / 3600)}h ${Math.floor((total % 3600) / 60)}m`;
}

export function joinPath(folder: string, name: string): string {
    return `${folder.replace(/\/+$/, '')}/${name}`;
}

export function parentPath(path: string): string {
    const parent = path.replace(/\/+$/, '').split('/').slice(0, -1).join('/');

    return parent === '' ? '/' : parent;
}

export function plural(count: number, word: string): string {
    const safe = Number.isFinite(count) && count > 0 ? count : 0;

    return `${safe.toLocaleString()} ${word}${safe === 1 ? '' : 's'}`;
}

const TYPES = { import: 'Import', export: 'Export', copy: 'Copy' } as const;

/** "Import from sftp://user@host:22/path" style titles, seen from the current server. */
export function describe(transfer: Transfer, current: string): string {
    const side = (part: Transfer['source']) => (part.kind === 'server' && part.identifier === current ? 'this server' : part.label);

    return `${TYPES[transfer.type]} from ${side(transfer.source)} to ${side(transfer.target)}`;
}

export const STATUS_LABELS: Record<Transfer['status'], string> = {
    queued: 'Waiting',
    running: 'Running',
    cancelling: 'Cancelling',
    done: 'Done',
    failed: 'Failed',
    cancelled: 'Cancelled',
};

export const STEP_LABELS: Record<Transfer['step'], string> = {
    wipe: 'Wiping the target folder',
    scan: 'Looking for files',
    transfer: 'Moving files',
    cleanup: 'Cleaning up',
    done: 'Finishing',
};
