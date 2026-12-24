import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { serverFilesQueryOptions, serverResourcesQueryOptions } from '@pterodactyl/sdk';
import { createExtensionTestHost, createTestServer } from '@pterodactyl/sdk/testing';
import * as api from '../api';
import TransferScreen, { readSearch } from './TransferScreen';

vi.mock('../api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../api')>()),
    getOverview: vi.fn(),
    getTransfer: vi.fn(),
    testConnection: vi.fn(),
    listRemote: vi.fn(),
    startImport: vi.fn(),
    cancelTransfer: vi.fn(),
    searchServers: vi.fn(),
}));

let host: ReturnType<typeof createExtensionTestHost> | undefined;

afterEach(() => {
    cleanup();
    host?.dispose();
    host = undefined;
    vi.clearAllMocks();
});

const transfer = (changes: Partial<api.Transfer> = {}): api.Transfer => ({
    id: 3,
    type: 'import',
    status: 'running',
    step: 'transfer',
    source: { kind: 'remote', label: 'sftp://foo@files.example.com:22', identifier: null, path: '/srv/old' },
    target: { kind: 'server', label: 'Survival', identifier: 'abcd1234', path: '/' },
    selection: [],
    options: { overwrite: false, wipe: false, archive: false },
    archive: null,
    files: { total: 40, ok: 9, failed: 1, skipped: 0 },
    bytes: { total: 4096, done: 1024 },
    current_path: 'world/region/r.0.0.mca',
    error: null,
    user: 'dev',
    elapsed: 75,
    created_at: '2026-10-11T12:00:00+00:00',
    finished_at: null,
    ...changes,
});

const overview = (changes: Partial<api.Overview> = {}): api.Overview => ({
    features: { import: true, export: true, copy: true },
    protocols: [
        { value: 'sftp', label: 'SFTP' },
        { value: 'ftp', label: 'FTP' },
    ],
    limits: { remote: 100 * 1024 * 1024, copy: 50 * 1024 * 1024 },
    can: { wipe: true, archive: true, read: true, write: true },
    active: null,
    history: [],
    ...changes,
});

function renderScreen(data: api.Overview, search: Record<string, unknown> = {}, state: 'running' | 'offline' | 'stopped' | 'starting' | 'stopping' = 'offline') {
    vi.mocked(api.getOverview).mockResolvedValue(data);
    const server = createTestServer({ owner: true, identifier: 'abcd1234', name: 'Survival' });
    host = createExtensionTestHost({ extensionId: 'file-transfer', prefix: 'xfer', server });
    host.queryClient.setQueryData(serverResourcesQueryOptions(server.attributes.uuid).queryKey, {
        object: 'stats',
        attributes: { current_state: state, is_suspended: false, resources: { memory_bytes: 0, cpu_absolute: 0, disk_bytes: 0, network_rx_bytes: 0, network_tx_bytes: 0, uptime: 0 } },
    });
    render(<TransferScreen data={{ pathname: '', search, params: { id: 'abcd1234' } }} />, { wrapper: host.Wrapper });
}

test('shows the running transfer with visible stat labels, percentage and details dialog, and lets it be cancelled', async () => {
    vi.mocked(api.cancelTransfer).mockResolvedValue(transfer({ status: 'cancelling' }));
    const finished = transfer({
        id: 2,
        status: 'done',
        step: 'done',
        elapsed: 30,
        files: { total: 7, ok: 4, failed: 1, skipped: 2 },
        bytes: { total: 4096, done: 2048 },
        options: { overwrite: false, wipe: false, archive: false, include: ['*.yml'], exclude: ['logs/'] },
    });
    vi.mocked(api.getTransfer).mockResolvedValue({ ...finished, problems: [{ path: 'big.bin', status: 'skipped', message: 'Larger than 100 MiB.' }] });
    renderScreen(overview({ active: transfer(), history: [finished] }));

    expect(await screen.findAllByText('Import from sftp://foo@files.example.com:22 to this server')).toHaveLength(2);
    expect(screen.getByText('10 of 40 files processed, 1.0 KiB of 4.0 KiB transferred.')).toBeTruthy();
    expect(screen.getByText('25%')).toBeTruthy();
    expect(screen.getByText('world/region/r.0.0.mca')).toBeTruthy();
    expect(screen.getByText('1m 15s')).toBeTruthy();
    expect(screen.getByText('Done with errors')).toBeTruthy();
    expect(screen.getByText('A new transfer can start once the running one is done.')).toBeTruthy();

    for (const label of ['Files copied', 'Files failed', 'Files skipped', 'Elapsed time']) {
        const element = screen.getByText(label);
        expect(element.className).not.toContain('sr-only');
    }

    expect(screen.getByText('Transferred')).toBeTruthy();
    expect(screen.getByText('Duration')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Details' }));
    const detailsDialog = await screen.findByRole('dialog');
    expect(within(detailsDialog).getByText('4 copied, 1 failed, 2 skipped (7 scanned files)')).toBeTruthy();
    expect(within(detailsDialog).getByText('2.0 KiB of 4.0 KiB in 30s')).toBeTruthy();
    expect(within(detailsDialog).getByText('Included patterns')).toBeTruthy();
    expect(within(detailsDialog).getByText('Excluded patterns')).toBeTruthy();
    expect(await within(detailsDialog).findByText('Skipped: Larger than 100 MiB.')).toBeTruthy();
    fireEvent.click(within(detailsDialog).getByRole('button', { name: 'Close' }));

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel transfer' }));
    await waitFor(() => expect(api.cancelTransfer).toHaveBeenCalledWith('abcd1234', 3));
});

test('tests the connection, browses the remote server and starts an import of the ticked files', async () => {
    vi.mocked(api.testConnection).mockResolvedValue({ home: '/home/foo', fingerprint: 'SHA256:abc' });
    vi.mocked(api.listRemote).mockResolvedValue({
        path: '/home/foo',
        entries: [
            { name: 'world', directory: true, size: 0, link: false },
            { name: 'server.jar', directory: false, size: 2048, link: false },
            { name: 'latest.log', directory: false, size: 7, link: true },
        ],
    });
    const queued = transfer({
        status: 'queued',
        step: 'scan',
        files: { total: 0, ok: 0, failed: 0, skipped: 0 },
        bytes: { total: 0, done: 0 },
        current_path: null,
        elapsed: 0,
    });
    vi.mocked(api.startImport).mockImplementation(async () => {
        vi.mocked(api.getOverview).mockResolvedValue(overview({ active: queued }));

        return queued;
    });
    renderScreen(overview(), { dir: '/plugins' });

    expect(await screen.findByText('Test the connection to browse the remote server.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Host'), { target: { value: 'files.example.com' } });
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'foo' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret' } });
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));

    expect(await screen.findByText('Host key SHA256:abc')).toBeTruthy();
    expect(await screen.findByText('server.jar')).toBeTruthy();
    expect(api.listRemote).toHaveBeenCalledWith('abcd1234', expect.objectContaining({ host: 'files.example.com', password: 'secret' }), '/home/foo');
    expect((screen.getByLabelText('Select latest.log') as HTMLButtonElement).getAttribute('aria-disabled') ?? (screen.getByLabelText('Select latest.log') as HTMLButtonElement).disabled).toBeTruthy();
    // Symlinks show an en dash instead of link-length bytes.
    const symlinkRow = screen.getByText('latest.log').closest('tr')!;
    expect(within(symlinkRow).getByText('–')).toBeTruthy();
    expect(within(symlinkRow).queryByText('7 B')).toBeNull();

    fireEvent.click(screen.getByLabelText('Select server.jar'));
    expect(screen.getByText(/1 item from \/home\/foo/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Skip'), { target: { value: 'logs/, *.log ,' } });
    expect((screen.getByLabelText('Target folder') as HTMLInputElement).value).toBe('/plugins');

    fireEvent.click(screen.getByRole('button', { name: 'Start import' }));
    await waitFor(() =>
        expect(api.startImport).toHaveBeenCalledWith(
            'abcd1234',
            expect.objectContaining({ root: '/home/foo', selection: ['server.jar'], target: '/plugins', fingerprint: 'SHA256:abc', wipe: false, overwrite: false, include: [], exclude: ['logs/', '*.log'] })
        )
    );
    expect(await screen.findByText('Waiting for the queue')).toBeTruthy();
    expect(screen.getByText('Waiting for a background worker to start the transfer.')).toBeTruthy();
    expect(screen.queryByText(/Found 0 files/)).toBeNull();
});

test('handles unhydrated counters defensively when starting a transfer and shows clear step copy', async () => {
    const nullCounters = transfer({
        status: 'queued',
        step: 'scan',
        files: { total: null as unknown as number, ok: null as unknown as number, failed: null as unknown as number, skipped: null as unknown as number },
        bytes: { total: null as unknown as number, done: null as unknown as number },
        current_path: null,
        elapsed: 0,
    });
    renderScreen(overview({ active: nullCounters }));

    expect(await screen.findByText('Waiting for a background worker to start the transfer.')).toBeTruthy();
    expect(screen.getByText('Files copied')).toBeTruthy();
    expect(screen.getByText('Elapsed time')).toBeTruthy();

    cleanup();
    host?.dispose();
    renderScreen(overview({ active: transfer({ status: 'running', step: 'wipe', files: { total: 0, ok: 0, failed: 0, skipped: 0 }, bytes: { total: 0, done: 0 }, current_path: null, elapsed: 2 }) }));
    expect(await screen.findByText('Deleting existing files in the target folder before scanning.')).toBeTruthy();
    expect(screen.queryByText(/Found 0 files/)).toBeNull();

    cleanup();
    host?.dispose();
    renderScreen(overview({ active: transfer({ status: 'running', step: 'scan', files: { total: 12, ok: 0, failed: 0, skipped: 0 }, bytes: { total: 2048, done: 0 }, current_path: null, elapsed: 4 }) }));
    expect(await screen.findByText('Found 12 files (2.0 KiB) so far.')).toBeTruthy();

    cleanup();
    host?.dispose();
    renderScreen(overview({ active: transfer({ status: 'running', step: 'transfer', files: { total: 0, ok: 0, failed: 0, skipped: 0 }, bytes: { total: 0, done: 0 }, current_path: null, elapsed: 5 }) }));
    expect(await screen.findByText('No files to transfer.')).toBeTruthy();
});

test('wiping the target folder needs the server name typed in, normalises blank target and resets confirmation after start', async () => {
    vi.mocked(api.testConnection).mockResolvedValue({ home: '/', fingerprint: null });
    vi.mocked(api.listRemote).mockResolvedValue({ path: '/', entries: [] });
    vi.mocked(api.startImport).mockResolvedValue(transfer({ status: 'queued', step: 'wipe', files: { total: 0, ok: 0, failed: 0, skipped: 0 }, bytes: { total: 0, done: 0 }, elapsed: 0 }));
    renderScreen(overview());

    fireEvent.change(await screen.findByLabelText('Host'), { target: { value: 'files.example.com' } });
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'foo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    expect(await screen.findByText('This folder is empty.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Target folder'), { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('switch', { name: /Wipe the target folder first/ }));
    expect(screen.getByRole('switch', { name: /Save the current files as an archive first/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Start import' }));

    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Wipe and import' }));
    expect(await within(dialog).findByText('The name does not match.')).toBeTruthy();
    expect(api.startImport).not.toHaveBeenCalled();

    fireEvent.change(within(dialog).getByLabelText('Type Survival to confirm'), { target: { value: 'Survival' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Wipe and import' }));
    await waitFor(() => expect(api.startImport).toHaveBeenCalledWith('abcd1234', expect.objectContaining({ wipe: true, archive: true, confirm: 'Survival', root: '/', target: '/', selection: [] })));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Start import' }));
    const reopened = await screen.findByRole('dialog');
    expect((within(reopened).getByLabelText('Type Survival to confirm') as HTMLInputElement).value).toBe('');
});

test('copying selected files handed over from the file manager defaults direction to out', async () => {
    vi.mocked(api.searchServers).mockResolvedValue([{ identifier: 'lobby123', name: 'Lobby', node: 'Dev Node' }]);
    renderScreen(overview({ can: { wipe: true, archive: true, read: true, write: true } }), { mode: 'copy', dir: '/plugins', files: ['a.jar', 'b.yml'] });
    host!.queryClient.setQueryData(serverFilesQueryOptions('abcd1234', '/plugins').queryKey, { object: 'list', data: [] });

    expect(await screen.findByText(/2 items from \/plugins/)).toBeTruthy();
    await waitFor(() => expect(api.searchServers).toHaveBeenCalledWith('abcd1234', 'out', ''));
});

test('ignores stale connection test results when credentials change in flight', async () => {
    let finish!: (value: { home: string; fingerprint: string | null }) => void;
    vi.mocked(api.testConnection).mockImplementation(
        () =>
            new Promise((done) => {
                finish = done;
            })
    );
    renderScreen(overview());

    fireEvent.change(await screen.findByLabelText('Host'), { target: { value: 'first.example.com' } });
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'foo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    await waitFor(() => expect(api.testConnection).toHaveBeenCalledTimes(1));

    fireEvent.change(screen.getByLabelText('Host'), { target: { value: 'second.example.com' } });
    finish({ home: '/home/foo', fingerprint: 'SHA256:stale' });

    await waitFor(() => expect(screen.queryByText('Host key SHA256:stale')).toBeNull());
    expect(screen.getByText('Test the connection to browse the remote server.')).toBeTruthy();
});

test('shows a retryable error state when loading transfers fails', async () => {
    vi.mocked(api.getOverview).mockRejectedValue(new Error('Panel unavailable'));
    const server = createTestServer({ owner: true, identifier: 'abcd1234', name: 'Survival' });
    host = createExtensionTestHost({ extensionId: 'file-transfer', prefix: 'xfer', server });
    host.queryClient.setDefaultOptions({ queries: { retry: false } });
    render(<TransferScreen data={{ pathname: '', search: {}, params: { id: 'abcd1234' } }} />, { wrapper: host.Wrapper });

    expect(await screen.findByText('Could not load transfers')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
});

test('wiping waits until the server is stopped', async () => {
    vi.mocked(api.testConnection).mockResolvedValue({ home: '/', fingerprint: null });
    vi.mocked(api.listRemote).mockResolvedValue({ path: '/', entries: [] });
    renderScreen(overview(), {}, 'running');

    fireEvent.change(await screen.findByLabelText('Host'), { target: { value: 'files.example.com' } });
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'foo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    expect(await screen.findByText('This folder is empty.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Start import' }) as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(screen.getByRole('switch', { name: /Wipe the target folder first/ }));
    expect(screen.getByText('Stop the server before wiping the folder. It is running right now.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Start import' }) as HTMLButtonElement).disabled).toBe(true);
});

test('only offers what the user may do', async () => {
    vi.mocked(api.searchServers).mockResolvedValue([{ identifier: 'lobby123', name: 'Lobby', node: 'Dev Node' }]);
    renderScreen(overview({ features: { import: false, export: false, copy: true }, can: { wipe: false, archive: false, read: false, write: true } }));

    expect(await screen.findByRole('tab', { name: 'Between servers' })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Import' })).toBeNull();
    expect(screen.getByText('No transfers yet')).toBeTruthy();
    expect(screen.getByText('Pick the server to copy from.')).toBeTruthy();
    await waitFor(() => expect(api.searchServers).toHaveBeenCalledWith('abcd1234', 'in', ''));
});

test('switches the transfer type with the tab bar', async () => {
    renderScreen(overview(), { mode: 'export' });

    const exporting = await screen.findByRole('tab', { name: 'Export' });
    expect(exporting.getAttribute('aria-selected')).toBe('true');

    fireEvent.click(screen.getByRole('tab', { name: 'Import' }));
    expect(screen.getByRole('tab', { name: 'Import' }).getAttribute('aria-selected')).toBe('true');
    expect(exporting.getAttribute('aria-selected')).toBe('false');
});

test('reads the folder and files handed over by the file manager', () => {
    expect(readSearch({ mode: 'export', dir: '/plugins', files: ['a.jar', 5, 'b.yml'] })).toEqual({ mode: 'export', dir: '/plugins', files: ['a.jar', 'b.yml'] });
    expect(readSearch({ mode: 'bogus', dir: 'relative' })).toEqual({ mode: null, dir: '/', files: [] });
    expect(readSearch(undefined)).toEqual({ mode: null, dir: '/', files: [] });
});
