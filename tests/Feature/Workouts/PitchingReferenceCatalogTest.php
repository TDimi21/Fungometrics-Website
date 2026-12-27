<?php
namespace Tests\Feature\Workouts;

use App\Models\{PlannerCustomDrill,WorkoutTemplate};
use App\Services\Workouts\PitchingReferenceCatalog;
use Tests\TestCase;

class PitchingReferenceCatalogTest extends TestCase
{
    public function test_review_is_read_only_and_import_preserves_existing_records_and_is_repeatable(): void
    {
        $existing=PlannerCustomDrill::create(['id'=>'existing-reverse','name'=>'Reverse Throws','bucket'=>'throwing','visibility'=>'public','source'=>'custom','data'=>['videoUrl'=>'https://example.com/original','description'=>'Original instructions']]);
        $before=$existing->fresh()->getAttributes();
        $service=app(PitchingReferenceCatalog::class);
        $report=$service->inspect();
        $this->assertSame(1,PlannerCustomDrill::count());
        $this->assertSame('matched',collect($report)->firstWhere('name','Reverse Throws')['status']);
        $service->import();
        $count=PlannerCustomDrill::count();
        $this->assertGreaterThan(100,$count);
        $template=WorkoutTemplate::where('slug','fmtrx-reference-arm-path')->firstOrFail();
        $this->assertSame('existing-reverse',$template->sections->flatMap->exercises->firstWhere('exercise_name','Reverse Throws')->exercise_id);
        $this->assertSame('https://example.com/original',$template->sections->flatMap->exercises->firstWhere('exercise_name','Reverse Throws')->metadata['video_url']);
        $service->import();
        $this->assertSame($count,PlannerCustomDrill::count());
        $this->assertSame(1,WorkoutTemplate::where('slug','fmtrx-reference-arm-path')->count());
        $this->assertSame($before,$existing->fresh()->getAttributes());
    }

    public function test_private_name_collision_stops_import_instead_of_duplicating_or_publishing_it(): void
    {
        PlannerCustomDrill::create(['id'=>'private','name'=>'Reverse Throws','bucket'=>'throwing','visibility'=>'private','data'=>[]]);
        $service=app(PitchingReferenceCatalog::class);
        $this->assertSame('restricted',collect($service->inspect())->firstWhere('name','Reverse Throws')['status']);
        try {$service->import();$this->fail('Import must be blocked.');} catch (\RuntimeException $e) {$this->assertStringContainsString('private',$e->getMessage());}
        $this->assertSame(1,PlannerCustomDrill::count());
        $this->assertSame(0,WorkoutTemplate::count());
    }
}
