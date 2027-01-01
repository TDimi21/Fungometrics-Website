<?php

declare(strict_types=1);

namespace App\Services\DataHub\Platforms\Rapsodo;

use App\Services\DataHub\Dictionary\TemplateFingerprintService;

final class RapsodoFieldMap
{
    private const FIELDS = [
        'no' => 'pitch_number',
        'time' => 'event_time',
        'pitchtype' => 'pitch_type',
        'velocity' => 'pitch_velocity_mph',
        'spinrate' => 'total_spin_rate_rpm',
        'truespin' => 'true_spin_rate_rpm',
        'spineff' => 'spin_efficiency_percent',
        'spindirection' => 'spin_direction_clock',
        'horzbreak' => 'horizontal_break_in',
        'vertbreak' => 'vertical_break_in',
        'strike' => 'strike',
        'relht' => 'release_height_ft',
        'relside' => 'release_side_ft',
        'rangle' => 'release_angle_deg',
        'hangle' => 'horizontal_release_angle_deg',
        'gyro' => 'gyro_degree',
    ];

    // Explicit units from the observed bullpen CSV; IVB is not ordinary vertical break.
    public const CSV_ALIASES = [
        'Game Pitch' => ['session_context.event_number', null, 'pitch_number'],
        'Pitch Created At' => ['session_context.event_timestamp', null, 'event_timestamp'],
        'PitchID' => ['session_context.event_identifier', null, 'pitch_id'],
        'Pitch Type' => ['pitching.tagged_pitch_type', null, 'pitch_type'],
        'Is Strike' => ['pitching.strike_result', null, 'strike'],
        'PlateLocSide (Inches)' => ['pitching.plate_location_side', 'in', 'plate_side_in'],
        'PlateLocHeight (Inches)' => ['pitching.plate_location_height', 'in', 'plate_height_in'],
        'RelSpeed (MPH)' => ['pitching.release_velocity', 'mph', 'pitch_velocity_mph'],
        'SpinRate' => ['pitching.spin_rate', 'rpm', 'total_spin_rate_rpm'],
        'TrueSpinRelease' => ['pitching.true_spin_rate', 'rpm', 'true_spin_rate_rpm'],
        'Spin Efficiency' => ['pitching.spin_efficiency', 'percent', 'spin_efficiency_percent'],
        'Spin Direction' => ['pitching.spin_direction_clock', null, 'spin_direction_clock'],
        'InducedVertBreak (Inches)' => ['pitching.induced_vertical_break', 'in', 'induced_vertical_break_in'],
        'HorzBreak (Inches)' => ['pitching.horizontal_break', 'in', 'horizontal_break_in'],
        'HorzRelAngle' => ['pitching.horizontal_release_angle', 'deg', 'horizontal_release_angle_deg'],
        'RelHeight (Feet)' => ['pitching.release_height', 'ft', 'release_height_ft'],
        'RelSide (Feet)' => ['pitching.release_side', 'ft', 'release_side_ft'],
        'Gyro Degree (deg)' => ['pitching.gyro_degree', 'deg', 'gyro_degree'],
    ];

    /** @return array<string, string> */
    public function resolve(array $headers): array
    {
        $known = self::FIELDS;
        foreach (self::CSV_ALIASES as $header => $definition) {
            $known[TemplateFingerprintService::normalize($header)] = $definition[2];
        }
        $known['pitcherfirstname'] = 'pitcher_first_name';
        $known['pitcherlastname'] = 'pitcher_last_name';
        $resolved = [];
        foreach ($headers as $header) {
            $normalized = TemplateFingerprintService::normalize((string) $header);
            if (isset($known[$normalized])) {
                $resolved[$known[$normalized]] = (string) $header;
            }
        }

        return $resolved;
    }

    /** @return array<int, string> */
    public function strongSignals(): array
    {
        return ['spinrate', 'truespin', 'spineff', 'spindirection', 'horzbreak', 'vertbreak', 'relht', 'relside', 'gyro', 'truespinrelease', 'spinefficiency', 'inducedvertbreakinches', 'horzbreakinches', 'relheightfeet', 'relsidefeet', 'gyrodeg', 'gyrodegreedeg'];
    }
}
