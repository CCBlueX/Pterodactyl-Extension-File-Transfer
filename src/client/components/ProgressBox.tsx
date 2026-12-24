import { useState } from 'react';
import { Check, CircleAlert, Clock, SkipForward } from 'lucide-react';
import { Button, Dialog, ProgressBar, Stat, TitledGreyBox, Tooltip } from '@pterodactyl/sdk';
import type { Transfer } from '../api';
import { STEP_LABELS, describe, formatBytes, formatDuration, plural } from '../lib/format';
import { StatusPill } from './Pill';

interface Props {
    transfer: Transfer;
    current: string;
    canCancel: boolean;
    cancelling: boolean;
    onCancel: () => void;
}

export default function ProgressBox({ transfer, current, canCancel, cancelling, onCancel }: Props) {
    const [confirming, setConfirming] = useState(false);
    const totalFiles = transfer.files?.total ?? 0;
    const copiedFiles = transfer.files?.ok ?? 0;
    const failedFiles = transfer.files?.failed ?? 0;
    const skippedFiles = transfer.files?.skipped ?? 0;
    const totalBytes = transfer.bytes?.total ?? 0;
    const doneBytes = transfer.bytes?.done ?? 0;
    const processedFiles = copiedFiles + failedFiles + skippedFiles;
    const queued = transfer.status === 'queued';
    const wiping = !queued && transfer.step === 'wipe';
    const scanning = !queued && transfer.step === 'scan';
    const indeterminate = queued || wiping || scanning;
    const percent = totalFiles > 0 ? Math.min(100, Math.round((processedFiles / totalFiles) * 100)) : transfer.step === 'cleanup' || transfer.step === 'done' ? 100 : 0;
    const status = queued ? 'Waiting for the queue' : transfer.status === 'cancelling' ? 'Stopping after the current file' : STEP_LABELS[transfer.step];

    const summary = queued
        ? 'Waiting for a background worker to start the transfer.'
        : wiping
          ? 'Deleting existing files in the target folder before scanning.'
          : scanning
            ? totalBytes > 0
                ? `Found ${plural(totalFiles, 'file')} (${formatBytes(totalBytes)}) so far.`
                : `Found ${plural(totalFiles, 'file')} so far.`
            : totalFiles === 0
              ? 'No files to transfer.'
              : `${processedFiles.toLocaleString()} of ${plural(totalFiles, 'file')} processed, ${formatBytes(doneBytes)} of ${formatBytes(totalBytes)} transferred.`;

    return (
        <TitledGreyBox title={describe(transfer, current)} className='xfer:mb-6'>
            <div className='xfer:grid xfer:gap-4'>
                <div className='xfer:flex xfer:flex-wrap xfer:items-center xfer:justify-between xfer:gap-3'>
                    <div className='xfer:flex xfer:items-center xfer:gap-3' role='status' aria-live='polite'>
                        <StatusPill status={transfer.status} />
                        <span className='xfer:text-sm xfer:text-foreground'>{status}</span>
                    </div>
                    {canCancel && transfer.status !== 'cancelling' && (
                        <Button.Danger size='small' onClick={() => setConfirming(true)}>
                            Cancel
                        </Button.Danger>
                    )}
                </div>
                <div>
                    <ProgressBar
                        value={indeterminate ? null : percent}
                        tone={transfer.status === 'cancelling' ? 'warning' : 'info'}
                        label='Transfer progress'
                        className={indeterminate ? 'xfer:animate-pulse' : undefined}
                    />
                    <div className='xfer:mt-2 xfer:flex xfer:flex-wrap xfer:items-center xfer:justify-between xfer:gap-2 xfer:text-xs xfer:text-muted-foreground'>
                        <p>{summary}</p>
                        {!indeterminate && totalFiles > 0 && <span className='xfer:font-medium xfer:tabular-nums xfer:text-foreground'>{percent}%</span>}
                    </div>
                </div>
                <div className='xfer:grid xfer:grid-cols-2 xfer:gap-3 xfer:sm:grid-cols-4'>
                    <Tooltip content='Files transferred successfully.'>
                        <div className='xfer:min-w-0'>
                            <Stat label='Files copied' value={copiedFiles.toLocaleString()} icon={Check} className='xfer:h-full xfer:min-w-0' />
                        </div>
                    </Tooltip>
                    <Tooltip content='Files that could not be transferred. Open Details after the transfer finishes to see why.'>
                        <div className='xfer:min-w-0'>
                            <Stat label='Files failed' value={failedFiles.toLocaleString()} icon={CircleAlert} tone={failedFiles > 0 ? 'danger' : 'neutral'} className='xfer:h-full xfer:min-w-0' />
                        </div>
                    </Tooltip>
                    <Tooltip content='Files skipped because they already exist, exceed the file size limit, or are links.'>
                        <div className='xfer:min-w-0'>
                            <Stat label='Files skipped' value={skippedFiles.toLocaleString()} icon={SkipForward} className='xfer:h-full xfer:min-w-0' />
                        </div>
                    </Tooltip>
                    <Tooltip content='Time since the transfer started running.'>
                        <div className='xfer:min-w-0'>
                            <Stat
                                label='Elapsed time'
                                value={queued ? 'Waiting' : formatDuration(transfer.elapsed)}
                                icon={Clock}
                                unavailable={queued}
                                className='xfer:h-full xfer:min-w-0'
                            />
                        </div>
                    </Tooltip>
                </div>
                {transfer.current_path && (
                    <p className='xfer:truncate xfer:text-xs xfer:text-muted-foreground' title={transfer.current_path}>
                        Current file: <span className='xfer:font-mono xfer:text-foreground'>{transfer.current_path}</span>
                    </p>
                )}
                {transfer.error && <p className='xfer:text-sm xfer:text-warning'>{transfer.error}</p>}
            </div>
            <Dialog.Confirm
                open={confirming}
                onClose={() => setConfirming(false)}
                title='Cancel this transfer?'
                confirm='Cancel transfer'
                pending={cancelling}
                onConfirmed={() => (onCancel(), setConfirming(false))}
            >
                Files that are already copied stay where they are.
            </Dialog.Confirm>
        </TitledGreyBox>
    );
}

