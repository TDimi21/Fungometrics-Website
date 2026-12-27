<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Services\Workouts\PitchingReferenceCatalog;
use Illuminate\Console\Command;

class ReconcilePitchingReference extends Command
{
    protected $signature = 'fmtrx:reconcile-pitching-reference {--apply : Import missing pitching records after review and authorization}';
    protected $description = 'Read-only comparison by default; preserves existing exercise IDs, videos, and Arm Path templates';

    public function handle(PitchingReferenceCatalog $catalog): int
    {
        $report = $this->option('apply') ? $catalog->import() : $catalog->inspect();
        $this->table(['Exercise', 'Status', 'Existing IDs'], array_map(fn ($r) => [$r['name'], $r['status'], implode(', ', $r['ids'])], $report));
        $this->info($this->option('apply') ? 'Missing pitching content imported; existing records preserved.' : 'Read-only comparison. No records changed.');
        return self::SUCCESS;
    }
}
