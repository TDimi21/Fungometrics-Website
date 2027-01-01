<?php

declare(strict_types=1);

namespace Database\Seeders;

use App\Services\DataHub\Dictionary\TemplateFingerprintService;
use App\Services\DataHub\Platforms\Rapsodo\RapsodoFieldMap;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use RuntimeException;

final class RapsodoCsvAliasSeeder extends Seeder
{
    public function run(): void
    {
        foreach ([['in', 'ft', 'in_to_ft'], ['ft', 'in', 'ft_to_in']] as [$source, $target, $key]) {
            $sourceId = DB::table('unit_definitions')->where('key', $source)->value('id');
            $targetId = DB::table('unit_definitions')->where('key', $target)->value('id');
            if ($sourceId && $targetId && ! DB::table('unit_conversions')->where('source_unit_id', $sourceId)->where('target_unit_id', $targetId)->exists()) {
                DB::table('unit_conversions')->insert([
                    'id' => (string) Str::uuid(), 'source_unit_id' => $sourceId, 'target_unit_id' => $targetId,
                    'transformation_key' => $key, 'is_active' => true, 'created_at' => now(), 'updated_at' => now(),
                ]);
            }
        }
        $platform = DB::table('platform_definitions')->where('key', 'rapsodo')->value('id');
        if ( ! $platform) {
            return;
        }
        foreach (RapsodoFieldMap::CSV_ALIASES as $header => [$concept, $unit]) {
            $normalized = TemplateFingerprintService::normalize($header);
            if (DB::table('baseball_concept_aliases')->where('platform_definition_id', $platform)->where('normalized_alias', $normalized)->exists()) {
                continue;
            }
            $conceptId = DB::table('baseball_concepts')->where('canonical_key', $concept)->value('id');
            if ( ! $conceptId) {
                throw new RuntimeException('Missing dictionary concept for Rapsodo CSV: '.$concept);
            }
            DB::table('baseball_concept_aliases')->insert([
                'id' => (string) Str::uuid(), 'platform_definition_id' => $platform,
                'normalized_alias' => $normalized, 'alias' => $header, 'baseball_concept_id' => $conceptId,
                'relationship_type' => 'exact_equivalent', 'source_unit_key' => $unit,
                'confidence' => 100, 'is_official' => true, 'status' => 'active',
                'metadata' => json_encode(['source_platform' => 'rapsodo', 'source_format' => 'bullpen_csv']),
                'created_at' => now(), 'updated_at' => now(),
            ]);
        }
    }
}
