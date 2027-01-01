<?php

declare(strict_types=1);

namespace Tests\Feature\DataHub;

use App\Services\DataHub\DTOs\ImportFileMetadata;
use App\Services\DataHub\Platforms\Rapsodo\RapsodoParser;
use App\Services\DataHub\Platforms\Rapsodo\RapsodoInspectionService;
use App\Services\Rapsodo\RapsodoTiltAverager;
use RuntimeException;
use Tests\TestCase;

final class RapsodoCsvParserTest extends TestCase
{
    public function test_bullpen_csv_preserves_identity_timestamp_raw_fields_and_units(): void
    {
        $file = $this->metadata(base_path('tests/Fixtures/DataHub/platforms/rapsodo/rapsodo_bullpen_70.csv'));
        $result = app(RapsodoInspectionService::class)->inspect($file);
        $this->assertSame(70, $result['counts']['populated_pitch_rows']);
        $this->assertSame(34, $result['counts']['columns_found']);
        $this->assertSame('Sample Pitcher', $result['players'][0]['source_name']);
        $this->assertFalse($result['players'][0]['identity_missing']);
        $this->assertSame('2026-12-30', $result['session']['primary_date']);
        $row = iterator_to_array(app(RapsodoParser::class)->parse($file))[0];
        $this->assertSame('2026-12-30 23:18:11', $row['occurred_at']);
        $this->assertSame('6.6', $row['induced_vertical_break_in']);
        $this->assertArrayNotHasKey('vertical_break_in', $row);
        $this->assertCount(34, $row['_raw']);
        $this->assertSame('1:06', app(RapsodoTiltAverager::class)->average(['1:6']));
    }

    /** @dataProvider invalidCsv */
    public function test_ambiguous_or_malformed_csv_is_rejected(string $mutation, string $message): void
    {
        $path = tempnam(sys_get_temp_dir(), 'rapsodo-test-');
        $source = file_get_contents(base_path('tests/Fixtures/DataHub/platforms/rapsodo/rapsodo_bullpen_70.csv'));
        if ('mixed' === $mutation) {
            $source = preg_replace('/Sample,Pitcher/', 'Another,Pitcher', $source, 1);
        }
        if ('duplicate' === $mutation) {
            $source = str_replace('PitchID,', 'Game Pitch,', $source);
        }
        if ('columns' === $mutation) {
            $source = str_replace('70,12-30', '70,extra,12-30', $source);
        }
        file_put_contents($path, $source);
        try {
            $this->expectException(RuntimeException::class);
            $this->expectExceptionMessage($message);
            app(RapsodoParser::class)->workbook($this->metadata($path));
        } finally {
            unlink($path);
        }
    }

    public function invalidCsv(): array
    {
        return [
            ['mixed', 'multiple pitchers'],
            ['duplicate', 'Duplicate Rapsodo column'],
            ['columns', 'different number of columns'],
        ];
    }

    private function metadata(string $path): ImportFileMetadata
    {
        return new ImportFileMetadata('bullpen.csv', filesize($path), 'csv', 'text/csv', $path);
    }
}
