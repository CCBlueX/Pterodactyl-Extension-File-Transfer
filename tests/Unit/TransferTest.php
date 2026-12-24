<?php

declare(strict_types=1);

namespace FileTransfer\Tests\Unit;

use Carbon\CarbonImmutable;
use FileTransfer\Models\Transfer;
use FileTransfer\Support\Cursor;
use Illuminate\Database\Capsule\Manager;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Schema\Blueprint;
use PHPUnit\Framework\TestCase;

final class TransferTest extends TestCase
{
    protected function setUp(): void
    {
        if (! class_exists(Manager::class) || ! extension_loaded('pdo_sqlite')) {
            $this->markTestSkipped('Needs Illuminate database and pdo_sqlite.');
        }

        $capsule = new Manager;
        $capsule->addConnection(['driver' => 'sqlite', 'database' => ':memory:']);
        $capsule->setAsGlobal();
        $capsule->bootEloquent();

        $capsule->schema()->create('ext_file_transfer_transfers', static function (Blueprint $table): void {
            $table->increments('id');
            $table->string('type', 8);
            $table->string('status', 12);
            $table->unsignedInteger('user_id')->nullable();
            $table->unsignedInteger('source_server_id')->nullable();
            $table->unsignedInteger('target_server_id')->nullable();
            $table->json('remote')->nullable();
            $table->text('credentials')->nullable();
            $table->text('source_root');
            $table->json('selection');
            $table->text('target_root');
            $table->json('options');
            $table->string('archive', 255)->nullable();
            $table->json('cursor')->nullable();
            $table->unsignedInteger('files_total')->default(0);
            $table->unsignedInteger('files_ok')->default(0);
            $table->unsignedInteger('files_failed')->default(0);
            $table->unsignedInteger('files_skipped')->default(0);
            $table->unsignedBigInteger('bytes_total')->default(0);
            $table->unsignedBigInteger('bytes_done')->default(0);
            $table->text('current_path')->nullable();
            $table->string('error', 500)->nullable();
            $table->unsignedTinyInteger('crashes')->default(0);
            $table->string('chain', 16)->nullable();
            $table->timestamp('started_at')->nullable();
            $table->timestamp('heartbeat_at')->nullable();
            $table->timestamp('finished_at')->nullable();
            $table->timestamps();
        });
    }

    protected function tearDown(): void
    {
        if (class_exists(Model::class)) {
            Model::shouldBeStrict(false);
        }
    }

    public function test_freshly_created_transfer_presents_integer_zero_counters_without_refresh(): void
    {
        Model::shouldBeStrict(true);

        $transfer = Transfer::query()->create([
            'type' => 'import',
            'status' => 'queued',
            'remote' => ['protocol' => 'sftp', 'host' => 'files.example.com', 'port' => 22, 'username' => 'foo'],
            'source_root' => '/srv',
            'selection' => [],
            'target_root' => '/',
            'options' => ['overwrite' => false, 'wipe' => false, 'archive' => false],
            'cursor' => Cursor::start(false)->toArray(),
        ]);
        $transfer->setRelation('source', null);
        $transfer->setRelation('target', null);
        $transfer->setRelation('user', null);

        $presented = $transfer->present();

        $this->assertSame('queued', $presented['status']);
        $this->assertSame('scan', $presented['step']);
        $this->assertSame(['total' => 0, 'ok' => 0, 'failed' => 0, 'skipped' => 0], $presented['files']);
        $this->assertSame(['total' => 0, 'done' => 0], $presented['bytes']);
        $this->assertSame(0, $presented['elapsed']);
        $this->assertNull($presented['current_path']);
        $this->assertNull($presented['error']);
        $this->assertNull($presented['archive']);
        $this->assertNull($presented['finished_at']);
    }

    public function test_copy_transfer_with_omitted_optional_columns_presents_cleanly(): void
    {
        Model::shouldBeStrict(true);

        $transfer = Transfer::query()->create([
            'type' => 'copy',
            'status' => 'queued',
            'source_root' => '/plugins',
            'selection' => ['a.jar'],
            'target_root' => '/plugins',
            'options' => ['overwrite' => true],
            'cursor' => Cursor::start(true)->toArray(),
        ]);
        $transfer->setRelation('source', null);
        $transfer->setRelation('target', null);
        $transfer->setRelation('user', null);

        $presented = $transfer->present();

        $this->assertSame('wipe', $presented['step']);
        $this->assertSame(['total' => 0, 'ok' => 0, 'failed' => 0, 'skipped' => 0], $presented['files']);
        $this->assertSame(['total' => 0, 'done' => 0], $presented['bytes']);
        $this->assertSame(0, $presented['elapsed']);
    }

    public function test_stringified_counters_and_elapsed_bounds_are_normalised_to_integers(): void
    {
        $started = CarbonImmutable::parse('2026-12-24T01:00:00+00:00');
        $finished = CarbonImmutable::parse('2026-12-24T01:01:15+00:00');

        $transfer = Transfer::query()->create([
            'type' => 'export',
            'status' => 'done',
            'remote' => ['protocol' => 'ftp', 'host' => '2001:db8::1', 'port' => 21, 'username' => 'bar'],
            'source_root' => '/',
            'selection' => [],
            'target_root' => '/backups',
            'options' => ['overwrite' => false, 'archive' => false],
            'cursor' => ['step' => 'done', 'folders' => [], 'item' => 10, 'offset' => 0, 'stage' => 'fetch', 'attempts' => 0, 'rate' => 0.0],
            'files_total' => '10',
            'files_ok' => '8',
            'files_failed' => '1',
            'files_skipped' => '1',
            'bytes_total' => '4096',
            'bytes_done' => '2048',
            'started_at' => $started,
            'finished_at' => $finished,
        ]);
        $transfer->setRelation('source', null);
        $transfer->setRelation('target', null);
        $transfer->setRelation('user', null);

        $presented = $transfer->present();

        $this->assertSame(['total' => 10, 'ok' => 8, 'failed' => 1, 'skipped' => 1], $presented['files']);
        $this->assertSame(['total' => 4096, 'done' => 2048], $presented['bytes']);
        $this->assertSame(75, $presented['elapsed']);
        $this->assertSame('ftp://bar@[2001:db8::1]:21', $presented['target']['label']);

        // Clock skew where finished_at precedes started_at never produces a negative duration.
        $transfer->finished_at = $started->subSeconds(10);
        $this->assertSame(0, $transfer->present()['elapsed']);
    }
}
