<?php

declare(strict_types=1);

namespace App\Services\DataHub\Platforms\Rapsodo;

use App\Services\DataHub\Contracts\ImportParserContract;
use App\Services\DataHub\Dictionary\TemplateFingerprintService;
use App\Services\DataHub\DTOs\ImportFileMetadata;
use App\Services\DataHub\DTOs\ImportInspectionResult;
use App\Services\DataHub\Support\SecureXlsxReader;
use RuntimeException;
use DateTimeImmutable;

final class RapsodoParser implements ImportParserContract
{
    public function __construct(
        private readonly SecureXlsxReader $xlsx,
        private readonly RapsodoFieldMap $fields,
    ) {
    }

    public function inspect(ImportFileMetadata $file): ImportInspectionResult
    {
        return new ImportInspectionResult($this->workbook($file));
    }

    public function parse(ImportFileMetadata $file): iterable
    {
        $workbook = $this->workbook($file);
        foreach ($workbook['source_rows'] as $sourceRow) {
            $row = ['_worksheet' => $workbook['worksheet'], '_source_row' => $sourceRow['_source_row'], '_raw' => array_diff_key($sourceRow, ['_source_row' => true])];
            foreach ($workbook['field_map'] as $canonical => $header) {
                $row[$canonical] = $sourceRow[$header] ?? '';
                $row['_raw'][$header] = $sourceRow[$header] ?? '';
            }
            $row['occurred_at'] = $this->csvTimestamp($row['event_timestamp'] ?? null);
            $row['event_time_display'] = null !== $row['occurred_at'] ? mb_substr($row['occurred_at'], 11) : $this->excelTime($row['event_time'] ?? null);
            $row['strike_boolean'] = $this->strike($row['strike'] ?? null);
            $row['pitch_type_canonical'] = $this->pitchType($row['pitch_type'] ?? null);
            yield $row;
        }
    }

    /** @return array<string, mixed> */
    public function workbook(ImportFileMetadata $file): array
    {
        if ( ! in_array(mb_strtolower($file->extension), ['xlsx', 'csv'], true)) {
            throw new RuntimeException('Upload a Rapsodo pitching CSV or XLSX file.');
        }
        $result = 'csv' === mb_strtolower($file->extension) ? $this->readCsv($file) : $this->xlsx->read((string) $file->path);
        $candidate = null;
        foreach ($result['sheets'] as $sheet) {
            foreach ($sheet['rows'] as $rowNumber => $values) {
                $headers = array_values($values);
                $normalized = array_map([TemplateFingerprintService::class, 'normalize'], $headers);
                $strongCount = count(array_intersect($this->fields->strongSignals(), $normalized));
                if ($strongCount >= 6 && (null === $candidate || $strongCount > $candidate['strongCount'])) {
                    $candidate = compact('sheet', 'rowNumber', 'headers', 'strongCount');
                }
                if ($rowNumber >= 50) {
                    break;
                }
            }
        }
        if (null === $candidate) {
            throw new RuntimeException('A Rapsodo pitching header row was not found.');
        }
        $headers = array_map(fn (string $header): string => trim(str_replace("\u{00A0}", ' ', $header)), $candidate['headers']);
        $columns = array_keys($candidate['sheet']['rows'][$candidate['rowNumber']]);
        $headerByColumn = array_combine($columns, $headers);
        $fieldMap = $this->fields->resolve($headers);
        $normalizedHeaders = array_map([TemplateFingerprintService::class, 'normalize'], $headers);
        if (count(array_unique($normalizedHeaders)) !== count($headers)) {
            throw new RuntimeException('Duplicate Rapsodo column names are not supported.');
        }
        if ( ! isset($fieldMap['pitch_number'], $fieldMap['pitch_type'], $fieldMap['pitch_velocity_mph'])) {
            throw new RuntimeException('Rapsodo pitch number, pitch type and velocity columns are required.');
        }
        $sourceRows = [];
        foreach ($candidate['sheet']['rows'] as $rowNumber => $values) {
            if ($rowNumber <= $candidate['rowNumber']) {
                continue;
            }
            if ('csv' === mb_strtolower($file->extension) && count($values) !== count($headers) && array_filter($values, fn ($v) => '' !== trim((string) $v))) {
                throw new RuntimeException('Rapsodo CSV row '.$rowNumber.' has a different number of columns than its header.');
            }
            $record = ['_source_row' => $rowNumber];
            foreach ($headerByColumn as $column => $header) {
                $record[$header] = trim((string) ($values[$column] ?? ''));
            }
            if ('' === trim((string) ($record[$fieldMap['pitch_number']] ?? ''))
                || [] === array_filter(array_diff_key($record, ['_source_row' => true]), fn (string $value): bool => '' !== $value)) {
                continue;
            }
            $sourceRows[] = $record;
        }
        $fieldMap = $this->fields->resolve($headers);
        $unknownHeaders = array_values(array_diff($headers, array_values($fieldMap)));
        $names = [];
        foreach ($sourceRows as $sourceRow) {
            $name = trim(($sourceRow[$fieldMap['pitcher_first_name'] ?? ''] ?? '').' '.($sourceRow[$fieldMap['pitcher_last_name'] ?? ''] ?? ''));
            if ('' !== $name) {
                $names[mb_strtolower($name)] = $name;
            }
        }
        if (count($names) > 1) {
            throw new RuntimeException('This Rapsodo file contains multiple pitchers. Export one pitcher per file before assigning a roster player.');
        }


        return [
            'player_name' => array_values($names)[0] ?? null,
            'worksheet' => $candidate['sheet']['name'],
            'worksheet_names' => array_column($result['sheets'], 'name'),
            'header_row' => $candidate['rowNumber'],
            'headers' => $headers,
            'header_count' => count($headers),
            'source_rows' => $sourceRows,
            'field_map' => $fieldMap,
            'unknown_headers' => $unknownHeaders,
            'detection_confidence' => min(100, 55 + $candidate['strongCount'] * 5),
            'workbook_warnings' => array_values(array_unique(array_merge(
                $result['warnings'],
                $candidate['sheet']['formulas'] > 0 ? ['Formula cells were not executed; only cached cell values were inspected.'] : [],
                [] !== $candidate['sheet']['merged_ranges'] ? ['Merged cells exist on the detected worksheet and were not expanded.'] : [],
            ))),
        ];
    }

    private function readCsv(ImportFileMetadata $file): array
    {
        if ( ! $file->path || ! is_readable($file->path) || filesize($file->path) > (int) config('data_hub.max_file_size_bytes')) {
            throw new RuntimeException('The Rapsodo CSV is unavailable or exceeds the upload limit.');
        }
        $handle = fopen($file->path, 'rb');
        if (false === $handle) {
            throw new RuntimeException('The Rapsodo CSV could not be opened.');
        }
        $rows = [];
        try {
            while (false !== ($values = fgetcsv($handle, 1024 * 1024, ',', '"', ''))) {
                if (count($rows) >= 100000 || count($values) > 128) {
                    throw new RuntimeException('The Rapsodo CSV exceeds the supported row or column limit.');
                }
                $values = array_map(function ($value): string {
                    $value = trim((string) $value);
                    if (str_contains($value, "\0") || ! mb_check_encoding($value, 'UTF-8')) {
                        throw new RuntimeException('Export the Rapsodo CSV using UTF-8 text encoding.');
                    }
                    return $value;
                }, $values);
                if ([] === $rows) {
                    $values[0] = preg_replace('/^\xEF\xBB\xBF/', '', $values[0]);
                }
                $rows[count($rows) + 1] = $values;
            }
        } finally {
            fclose($handle);
        }
        return ['sheets' => [['name' => 'CSV', 'rows' => $rows, 'formulas' => 0, 'merged_ranges' => []]], 'warnings' => []];
    }

    private function csvTimestamp(mixed $value): ?string
    {
        if ( ! is_string($value) || '' === trim($value)) {
            return null;
        }
        $date = DateTimeImmutable::createFromFormat('!m-d-Y H:i:s', trim($value));
        return $date && $date->format('m-d-Y H:i:s') === trim($value) ? $date->format('Y-m-d H:i:s') : null;
    }

    private function excelTime(mixed $value): ?string
    {
        if ( ! is_numeric($value)) {
            return null;
        }
        $seconds = (int) round(fmod((float) $value, 1.0) * 86400);

        return gmdate('H:i:s', $seconds);
    }

    private function strike(mixed $value): ?bool
    {
        return match (mb_strtolower(trim((string) $value))) {
            'y', 'yes', 'true', '1' => true,
            'n', 'no', 'false', '0' => false,
            default => null,
        };
    }

    private function pitchType(mixed $value): ?string
    {
        return match (mb_strtoupper(trim((string) $value))) {
            'FB' => 'Fastball',
            '2FB' => 'Two-Seam Fastball',
            'CV' => 'Curveball',
            'SL' => 'Slider',
            'KN' => 'Knuckleball',
            default => null,
        };
    }
}
