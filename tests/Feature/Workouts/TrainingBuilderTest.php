<?php

namespace Tests\Feature\Workouts;

use App\Models\{User, Team, PlannerCustomDrill, DailyPlan};
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class TrainingBuilderTest extends TestCase
{
    public function test_framework_sections_preserve_existing_exercises_and_assignment_snapshots(): void
    {
        config(['access.temporary_full_access.enabled' => true]);
        $coach = User::factory()->create(['type' => 'coach']);
        $player = User::factory()->create(['type' => 'player']);
        $team = Team::factory()->create();
        $this->grantTeamAccess($coach, $team);
        $this->grantTeamAccess($player, $team);
        Sanctum::actingAs($coach, ['coach']);
        $drill = PlannerCustomDrill::create(['id'=>(string)Str::uuid(),'created_by'=>$coach->id,'name'=>'Existing library drill','bucket'=>'throwing','visibility'=>'private','data'=>['videoUrl'=>'https://example.com/instruction']]);
        $before = $drill->fresh()->getAttributes();
        $exercise = ['exercise_id'=>$drill->id,'exercise_name'=>$drill->name,'prescription_text'=>'Follow the existing instructions.','sets_min'=>2,'reps_min'=>5,'ball_weights'=>['5 oz','7 oz'],'metadata'=>['video_url'=>'https://example.com/instruction','weight_prescriptions'=>[['weight'=>5,'unit'=>'oz','sets'=>2,'reps'=>5],['weight'=>7,'unit'=>'oz','sets'=>1,'reps'=>5]]]];
        $payload = ['name'=>'Pitching routine','sport'=>'Baseball','category'=>'pitching','sections'=>[
            ['name'=>'Weighted Balls','section_type'=>'throwing','exercises'=>[$exercise]],
            ['name'=>'Long Toss','section_type'=>'throwing','exercises'=>[$exercise]],
            ['name'=>'Recovery','section_type'=>'recovery','exercises'=>[]],
        ]];
        $template = $this->postJson('/api/coach/workout-templates', $payload)->assertCreated()->json('data');
        $this->assertSame($drill->id, $template['sections'][0]['exercises'][0]['exercise_id']);
        $this->assertCount(2, $template['sections'][0]['exercises'][0]['metadata']['weight_prescriptions']);
        $id=(string)Str::uuid();
        $request=['id'=>$id,'team_id'=>$team->id,'date'=>'2026-12-28','player_ids'=>[$player->id]];
        $plan=$this->postJson('/api/coach/workout-templates/'.$template['id'].'/use',$request)->assertCreated()->json('data');
        $this->assertCount(2, array_filter($plan['buckets'], fn($b)=>$b['type']==='throwing'));
        $this->assertCount(0, array_filter($plan['buckets'], fn($b)=>$b['type']==='recovery'));
        $snapshot=DailyPlan::findOrFail($id)->buckets;
        $this->postJson('/api/coach/workout-templates/'.$template['id'].'/use',$request)->assertCreated();
        $this->assertSame(1,DailyPlan::whereKey($id)->count());
        $payload['version']=$template['version'];
        $payload['sections'][0]['exercises'][0]['sets_min']=3;
        $this->putJson('/api/coach/workout-templates/'.$template['id'],$payload)->assertOk();
        $this->assertSame($snapshot,DailyPlan::findOrFail($id)->buckets);
        $this->assertSame($before,$drill->fresh()->getAttributes());
        $this->assertSame(1,PlannerCustomDrill::whereKey($drill->id)->count());
    }
    public function test_library_pages_keep_private_drills_out_of_public_results(): void
    {
        config(['access.temporary_full_access.enabled' => true]);
        $coach = User::factory()->create(['type' => 'coach']);
        Sanctum::actingAs($coach, ['coach']);
        foreach (['Public A', 'Public B', 'Private C'] as $name) {
            PlannerCustomDrill::create(['id'=>(string)Str::uuid(), 'created_by'=>$coach->id, 'name'=>$name, 'bucket'=>'hitting', 'visibility'=>str_starts_with($name, 'Public') ? 'public' : 'private', 'data'=>[]]);
        }
        $first=$this->getJson('/api/coach/drills/library?q=Public&limit=1')->assertOk()->assertJsonPath('meta.has_more',true)->json('data');
        $second=$this->getJson('/api/coach/drills/library?q=Public&limit=1&offset=1')->assertOk()->assertJsonPath('meta.has_more',false)->json('data');
        $this->assertCount(1,$first);
        $this->assertCount(1,$second);
        $this->assertNotSame($first[0]['id'],$second[0]['id']);
        $this->getJson('/api/coach/drills/library?q=Private')->assertOk()->assertJsonCount(0,'data');
    }

    public function test_scripted_bullpen_remains_coach_controlled_when_saved_in_a_template(): void
    {
        $sequence=[['pitchType'=>'FB','intendedCoord'=>1800]];
        $this->expectException(\Illuminate\Validation\ValidationException::class);
        \App\Services\Planner\PlayerAssignmentRules::validate([['items'=>[['metadata'=>['session_type'=>'bullpen','session_variant'=>'scripted_bullpen','script_plan'=>$sequence]]]]]);
    }
}
