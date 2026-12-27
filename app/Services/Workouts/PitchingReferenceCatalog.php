<?php

declare(strict_types=1);

namespace App\Services\Workouts;

use App\Models\{PlannerCustomDrill, WorkoutTemplate};
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use RuntimeException;

/** Additive, explicit import of user-supplied pitching content; never modifies existing drills. */
class PitchingReferenceCatalog
{
    public function source(): array
    {
        return json_decode(file_get_contents(database_path('data/training-planner-pitching-reference.json')), true, 512, JSON_THROW_ON_ERROR);
    }

    public function key(string $name): string
    {
        return Str::lower(preg_replace('/[^\pL\pN]+/u', '', $name));
    }

    public function rows(): array
    {
        $source = $this->source();
        $buckets = ['pitcher_bands'=>'arm_care', 'pitcher_med_ball'=>'strength_secondary', 'pitcher_plyocare'=>'throwing', 'pitcher_long_toss'=>'throwing', 'pitcher_flat_ground'=>'pitching'];
        $rows = [];
        foreach ($source['sections'] as $section) {
            foreach ($section['drills'] as $drill) {
                $rows[$this->key($drill['exercise_name'])] ??= $drill + ['bucket'=>$buckets[$section['type']] ?? $section['type']];
            }
        }
        foreach (array_merge($source['medicine'], array_merge(...array_column($source['tread'], 'rows'))) as $drill) {
            $key = $this->key($drill['exercise_name']);
            $rows[$key] = array_replace_recursive($rows[$key] ?? [], $drill + ['bucket'=>isset($drill['metadata']['tread_group']) ? 'throwing' : 'strength_secondary']);
        }
        return $rows;
    }

    public function inspect(): array
    {
        // A global template must never expose another coach's private drill.
        $existing = PlannerCustomDrill::withTrashed()->get()->groupBy(fn ($d) => $this->key($d->name));
        $report = [];
        foreach ($this->rows() as $key => $row) {
            $allMatches = $existing->get($key, collect());
            $matches = $allMatches->filter(fn ($d) => $d->visibility === 'public' && !$d->trashed());
            $report[] = ['key'=>$key, 'name'=>$row['exercise_name'], 'status'=>$matches->count() > 1 ? 'ambiguous' : ($matches->isEmpty() ? ($allMatches->isEmpty() ? 'missing' : 'restricted') : 'matched'), 'ids'=>$matches->pluck('id')->all()];
        }
        return $report;
    }

    public function import(): array
    {
        return DB::transaction(function () {
            $report = $this->inspect();
            if (collect($report)->contains(fn ($r) => in_array($r['status'], ['ambiguous','restricted'], true))) throw new RuntimeException('Resolve ambiguous, private or archived drill matches before importing. No records changed.');
            $rows = $this->rows();
            $ids = [];
            foreach ($report as $match) {
                $row = $rows[$match['key']];
                $id = $match['ids'][0] ?? 'pitching-ref-'.sha1($match['key']);
                $ids[$match['key']] = $id;
                PlannerCustomDrill::firstOrCreate(['id'=>$id], [
                    'created_by'=>null, 'team_id'=>null, 'name'=>$row['exercise_name'], 'bucket'=>$row['bucket'],
                    'category_group'=>'FlameBangers', 'equipment'=>$row['equipment'] ?? '', 'visibility'=>'public', 'source'=>'flamebangers',
                    'data'=>['description'=>$row['prescription_text'], 'coachCue'=>$row['instructions'] ?? '', 'metadata'=>$row['metadata'] ?? [], 'videoUrl'=>$row['metadata']['video_url'] ?? null, 'reference_source'=>$this->source()['sha256']],
                ]);
            }
            // Preserve an existing Arm Path master even when it has another slug.
            $exists = WorkoutTemplate::where(function ($q) {
                $q->where('slug', 'fmtrx-reference-arm-path')->orWhere('program_type', 'The Yard · Arm Path')->orWhere('name', 'like', '%Arm Path%');
            })->where('is_public', true)->exists();
            if (!$exists) {
                $source = $this->source();
                $order = [2,1,3,4,5,6,7,8];
                $types = ['movement_prep','movement_prep','arm_care','strength_secondary','throwing','throwing','pitching','recovery'];
                $names = ['Dynamic Warm-Up','Mobility','Arm Prep / Arm Care','Medicine Balls','Weighted Balls','Long Toss','Flat Ground','Recovery'];
                $sections = [];
                foreach ($order as $i => $index) {
                    $section = $source['sections'][$index];
                    $drills = $index === 3 ? array_merge($section['drills'], $source['sections'][0]['drills']) : $section['drills'];
                    $exercises = array_map(function ($d) use ($ids) {
                        $id = $ids[$this->key($d['exercise_name'])];
                        $existing = PlannerCustomDrill::findOrFail($id)->toDrillArray();
                        $metadata = $d['metadata'] ?? [];
                        $video = $existing['videoUrl'] ?? $existing['video_url'] ?? $existing['metadata']['video_url'] ?? null;
                        if ($video) $metadata['video_url'] = $video;
                        return array_merge($d, ['exercise_id'=>$id, 'metadata'=>$metadata]);
                    }, $drills);
                    $sections[] = ['name'=>$names[$i], 'section_type'=>$types[$i], 'instructions'=>$section['hint'], 'exercises'=>$exercises];
                }
                $template = app(WorkoutTemplateService::class)->write(['name'=>'FlameBangers — Arm Path Workout','slug'=>'fmtrx-reference-arm-path','sport'=>'baseball','category'=>'pitching','program_type'=>'The Yard · Arm Path','estimated_duration_minutes'=>90,'sections'=>$sections]);
                $template->update(['is_public'=>true,'is_premade'=>true]);
            }
            return $report;
        });
    }
}
