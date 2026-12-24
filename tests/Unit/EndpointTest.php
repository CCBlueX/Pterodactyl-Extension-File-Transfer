<?php

declare(strict_types=1);

namespace FileTransfer\Tests\Unit;

use FileTransfer\Remote\Endpoint;
use PHPUnit\Framework\TestCase;

final class EndpointTest extends TestCase
{
    public function test_input_defaults_ports_and_normalises_hosts_and_secrets(): void
    {
        $sftp = Endpoint::fromInput([
            'protocol' => 'sftp',
            'host' => ' [2001:DB8::1] ',
            'username' => 'alice',
            'private_key' => "  key-body \n",
            'passphrase' => 'pw',
            'insecure' => true,
        ]);

        $this->assertSame('2001:db8::1', $sftp->host);
        $this->assertSame(22, $sftp->port);
        $this->assertSame('key-body', $sftp->privateKey);
        $this->assertFalse($sftp->insecure);
        $this->assertSame(['protocol' => 'sftp', 'host' => '2001:db8::1', 'port' => 22, 'username' => 'alice'], $sftp->remote());
        $this->assertSame('SHA256:verified', $sftp->secrets('SHA256:verified')['fingerprint']);

        $ftps = Endpoint::fromInput([
            'protocol' => 'ftps',
            'host' => 'Files.Example.Com',
            'port' => null,
            'username' => 'bob',
            'password' => 'secret',
            'private_key' => 'ignored',
            'insecure' => true,
        ]);

        $this->assertSame('files.example.com', $ftps->host);
        $this->assertSame(21, $ftps->port);
        $this->assertSame('', $ftps->privateKey);
        $this->assertTrue($ftps->insecure);
    }

    public function test_stored_endpoint_round_trip(): void
    {
        $original = Endpoint::fromInput([
            'protocol' => 'sftp',
            'host' => 'files.example.com',
            'port' => 2222,
            'username' => 'alice',
            'password' => 'secret',
            'fingerprint' => 'SHA256:abc',
        ]);

        $restored = Endpoint::fromStored($original->remote(), $original->secrets());

        $this->assertSame(2222, $restored->port);
        $this->assertSame('secret', $restored->password);
        $this->assertSame('SHA256:abc', $restored->fingerprint);
    }
}
