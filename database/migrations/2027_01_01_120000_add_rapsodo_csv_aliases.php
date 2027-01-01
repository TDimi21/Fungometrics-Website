<?php

declare(strict_types=1);
use Illuminate\Database\Migrations\Migration;

return new class () extends Migration {
    public function up(): void
    {
        app(\Database\Seeders\RapsodoCsvAliasSeeder::class)->run();
    }
    public function down(): void
    {
        // Preserve aliases already referenced by approved imports and mapping versions.
    }
};
