<?php
namespace Tests\Feature\Video;

use App\Models\{CoachTeam, PlayerTeam, PlayerVideo, Team, User};
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class PlayerVideoTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        // Synthetic upload fixtures contain no media; real metadata validation has its own tests.
        $this->mock(\App\Services\Video\VideoDuration::class)->shouldReceive('validate')->andReturn(14.9);
    }
    private function actor(string $role): User { return User::factory()->create(['type' => $role]); }
    private function login(User $user): void { Sanctum::actingAs($user, [$user->type]); }
    private function upload(User $player, array $extra = []) {
        return $this->postJson('/api/player-videos', array_merge(['player_id' => $player->id, 'title' => 'Mechanics', 'category' => 'pitching',
            'video' => UploadedFile::fake()->create('clip.mp4', 16, 'video/mp4')], $extra));
    }
    public function test_selected_sharing_and_revocation_control_metadata_and_bytes(): void
    {
        Storage::fake('player_videos');
        $player = $this->actor('player'); $coach = $this->actor('coach'); $other = $this->actor('coach');
        $team = Team::factory()->create();
        foreach ([$player, $coach, $other] as $user) $this->grantTeamAccess($user, $team);
        $this->login($player);
        $id = $this->upload($player)->assertCreated()->json('data.id');
        $private = $this->upload($player)->assertCreated()->json('data.id');
        $this->assertStringNotContainsString('path', $this->getJson('/api/player-videos?player_id='.$player->id)->getContent());
        $this->login($coach);
        $this->getJson('/api/player-videos?player_id='.$player->id)->assertJsonCount(0, 'data');
        $this->getJson("/api/player-videos/$id/content")->assertNotFound();
        $this->login($player);
        $share = $this->postJson("/api/player-videos/$id/shares", ['team_id' => $team->id, 'coach_id' => $coach->id])->assertOk()->json('data.shares.0.id');
        $this->login($coach);
        $this->getJson('/api/player-videos?player_id='.$player->id)->assertJsonCount(1, 'data');
        $this->getJson("/api/player-videos/$id/content")->assertOk();
        $this->getJson("/api/player-videos/$private/content")->assertNotFound();
        $this->deleteJson("/api/player-videos/$id")->assertForbidden();
        $this->postJson("/api/player-videos/$id/shares", ['team_id' => $team->id])->assertForbidden();
        $this->login($other); $this->getJson("/api/player-videos/$id/content")->assertNotFound();
        $this->login($player); $this->deleteJson("/api/player-videos/$id/shares/$share")->assertNoContent();
        $this->login($coach); $this->getJson("/api/player-videos/$id/content")->assertNotFound();
        $this->login($player); $this->postJson("/api/player-videos/$id/shares", ['team_id' => $team->id])->assertOk();
        $this->login($other); $this->getJson("/api/player-videos/$id/content")->assertOk();
        PlayerTeam::where('user_id', $player->id)->delete();
        $this->getJson("/api/player-videos/$id/content")->assertNotFound();
        $this->login($player); $this->deleteJson("/api/player-videos/$id")->assertNoContent();
        $this->assertDatabaseMissing('player_videos', ['id' => $id]);
    }
    public function test_coach_upload_is_attached_to_roster_player_and_player_controls_access(): void
    {
        Storage::fake('player_videos');
        $player = $this->actor('player'); $coach = $this->actor('coach'); $other = $this->actor('player');
        $team = Team::factory()->create();
        $this->grantTeamAccess($player, $team); $this->grantTeamAccess($coach, $team);
        $this->login($coach);
        $this->upload($other, ['team_id' => $team->id])->assertForbidden();
        $id = $this->upload($player, ['team_id' => $team->id])->assertCreated()->json('data.id');
        $this->getJson("/api/player-videos/$id/content")->assertOk();
        $this->login($player);
        $share = $this->getJson('/api/player-videos?player_id='.$player->id)->assertJsonCount(1, 'data')->json('data.0.shares.0.id');
        $this->deleteJson("/api/player-videos/$id/shares/$share")->assertNoContent();
        $this->login($coach); $this->getJson("/api/player-videos/$id/content")->assertNotFound();
        $this->login($other); $this->getJson("/api/player-videos/$id/content")->assertForbidden();
    }
    public function test_player_can_upload_directly_to_coach_or_team_across_library_views(): void
    {
        Storage::fake('player_videos');
        $player = $this->actor('player'); $coach = $this->actor('coach'); $other = $this->actor('coach');
        $team = Team::factory()->create();
        foreach ([$player, $coach, $other] as $user) $this->grantTeamAccess($user, $team);
        $this->login($player);
        $id = $this->upload($player, ['share_team_id' => $team->id, 'share_coach_id' => $coach->id])
            ->assertCreated()->assertJsonPath('data.shares.0.coach_id', $coach->id)->json('data.id');
        $this->login($coach);
        // Web all-player gallery and native player-filtered gallery read the same clip.
        $this->getJson('/api/player-videos')->assertJsonPath('data.0.id', $id);
        $this->getJson('/api/player-videos?player_id='.$player->id)->assertJsonPath('data.0.id', $id);
        $this->getJson("/api/player-videos/$id/content")->assertOk();
        $this->login($other);
        $this->getJson('/api/player-videos')->assertJsonCount(0, 'data');
        $this->getJson("/api/player-videos/$id/content")->assertNotFound();
        $this->login($player);
        $teamId = $this->upload($player, ['share_team_id' => $team->id])->assertCreated()->json('data.id');
        foreach ([$coach, $other] as $viewer) {
            $this->login($viewer);
            $this->getJson("/api/player-videos/$teamId/content")->assertOk();
        }
    }
    public function test_invalid_upload_recipient_does_not_save_a_clip(): void
    {
        Storage::fake('player_videos');
        $player = $this->actor('player'); $coach = $this->actor('coach');
        $team = Team::factory()->create(); $outside = Team::factory()->create();
        $this->grantTeamAccess($player, $team); $this->grantTeamAccess($coach, $outside);
        $this->login($player);
        $this->upload($player, ['share_team_id' => $outside->id])->assertForbidden();
        $this->upload($player, ['share_team_id' => $team->id, 'share_coach_id' => $coach->id])->assertForbidden();
        $this->upload($player, ['share_coach_id' => $coach->id])->assertUnprocessable();
        $this->assertDatabaseCount('player_videos', 0);
        $this->assertCount(0, Storage::disk('player_videos')->allFiles());
    }
    public function test_development_video_categories_filter_before_pagination_and_respect_access(): void
    {
        Storage::fake('player_videos');
        $player = $this->actor('player'); $coach = $this->actor('coach');
        $team = Team::factory()->create();
        $this->grantTeamAccess($player, $team); $this->grantTeamAccess($coach, $team);
        $this->login($player);
        $pitching = $this->upload($player, ['category' => 'pitching', 'share_team_id' => $team->id])->assertCreated()->json('data.id');
        $hitting = $this->upload($player, ['category' => 'hitting', 'share_team_id' => $team->id])->assertCreated()->json('data.id');
        $this->upload($player, ['category' => 'pitching'])->assertCreated();
        // More than a page of other-category clips must not hide the pitching clip.
        $source = PlayerVideo::findOrFail($hitting);
        for ($i = 0; $i < 21; $i++) $source->replicate()->save();
        $this->getJson('/api/player-videos?player_id='.$player->id.'&category=pitching')->assertJsonCount(2, 'data');
        $this->login($coach);
        foreach (['pitching' => $pitching, 'hitting' => $hitting] as $category => $id) {
            $this->getJson('/api/player-videos?player_id='.$player->id.'&category='.$category)
                ->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $id);
        }
        $this->getJson('/api/player-videos?category=invalid')->assertUnprocessable();
    }
    public function test_upload_validation_and_context(): void
    {
        Storage::fake('player_videos'); $player = $this->actor('player'); $this->login($player);
        $this->getJson('/api/player-videos/context')->assertOk()->assertJsonPath('role', 'player');
        $this->upload($player, ['video' => UploadedFile::fake()->create('bad.html', 1, 'text/html')])->assertUnprocessable();
        $this->upload($player, ['video' => UploadedFile::fake()->create('big.mp4', 102401, 'video/mp4')])->assertUnprocessable();
        $other = $this->actor('player'); $this->upload($other)->assertForbidden();
        $this->assertCount(0, Storage::disk('player_videos')->allFiles());
    }
    public function test_authenticated_range_playback_and_coach_membership_loss(): void
    {
        Storage::fake('player_videos');
        $player = $this->actor('player'); $coach = $this->actor('coach'); $team = Team::factory()->create();
        $this->grantTeamAccess($player, $team); $this->grantTeamAccess($coach, $team);
        $this->login($player); $id = $this->upload($player)->assertCreated()->json('data.id');
        $this->postJson("/api/player-videos/$id/shares", ['team_id' => $team->id])->assertOk();
        $this->login($coach);
        // UploadedFile::fake reports a size but writes an empty file; supply bytes for the range test.
        Storage::disk('player_videos')->put(PlayerVideo::findOrFail($id)->path, '0123456789');
        $this->withHeader('Range', 'bytes=0-3')->get("/api/player-videos/$id/content")->assertStatus(206)->assertHeader('Content-Length', '4');
        CoachTeam::where('coach_id', $coach->id)->delete();
        $this->getJson('/api/player-videos?player_id='.$player->id)->assertJsonCount(0, 'data');
        $this->getJson("/api/player-videos/$id/content")->assertNotFound();
    }
    public function test_library_quota_and_account_deletion_remove_private_files(): void
    {
        // AccountDeletionTest covers throttling; isolate this storage cleanup check from shared rate counters.
        $this->withoutMiddleware(\Illuminate\Routing\Middleware\ThrottleRequests::class);
        Storage::fake('player_videos');
        $player = User::factory()->create(['type' => 'player', 'password' => \Illuminate\Support\Facades\Hash::make('CorrectPassword1!')]);
        $this->login($player); $id = $this->upload($player)->assertCreated()->json('data.id');
        $video = PlayerVideo::findOrFail($id); $path = $video->path;
        $video->update(['bytes' => 2 * 1024 * 1024 * 1024]);
        $this->upload($player)->assertUnprocessable();
        $this->assertCount(1, Storage::disk('player_videos')->allFiles());
        Storage::disk('player_videos')->put('thumbnails/'.$id.'.jpg', 'cached preview');
        $auth = $this->postJson('/api/me/account-deletion/authorize', ['password' => 'CorrectPassword1!'])->assertOk();
        $this->deleteJson('/api/me/account', ['confirmation' => 'DELETE', 'confirmation_token' => $auth->json('data.confirmation_token')])->assertOk();
        Storage::disk('player_videos')->assertMissing($path);
        Storage::disk('player_videos')->assertMissing('thumbnails/'.$id.'.jpg');
        $this->assertDatabaseMissing('player_videos', ['id' => $id]);
    }

    public function test_duration_validation_rejects_before_saving_any_file(): void
    {
        Storage::fake('player_videos');
        $player = $this->actor('player'); $this->login($player);
        $this->instance(\App\Services\Video\VideoDuration::class, new class extends \App\Services\Video\VideoDuration {
            public function validate(UploadedFile $file): float
            {
                return $this->validateMetadata(['format' => ['duration' => 15.001], 'streams' => [['codec_type' => 'video']]]);
            }
        });
        $this->upload($player)->assertUnprocessable()->assertJsonValidationErrors('video');
        $this->assertDatabaseCount('player_videos', 0);
        $this->assertCount(0, Storage::disk('player_videos')->allFiles());
    }
    public function test_missing_probe_blocks_upload_with_recoverable_error(): void
    {
        Storage::fake('player_videos');
        $player = $this->actor('player'); $this->login($player);
        config(['player_videos.ffprobe_binary' => '/not-installed/ffprobe']);
        $this->instance(\App\Services\Video\VideoDuration::class, new \App\Services\Video\VideoDuration);
        $this->upload($player)->assertStatus(503);
        $this->assertDatabaseCount('player_videos', 0);
    }

    public function test_all_players_gallery_only_returns_authorized_videos(): void
    {
        Storage::fake('player_videos');
        $first = $this->actor('player'); $second = $this->actor('player');
        $coach = $this->actor('coach'); $otherCoach = $this->actor('coach');
        $team = Team::factory()->create();
        foreach ([$first, $second, $coach, $otherCoach] as $actor) $this->grantTeamAccess($actor, $team);
        $this->login($first);
        $shared = $this->upload($first)->assertCreated()->json('data.id');
        $this->upload($first)->assertCreated(); // A private clip must never enter the coach gallery.
        $this->postJson("/api/player-videos/$shared/shares", ['team_id'=>$team->id, 'coach_id'=>$coach->id])->assertOk();
        $this->login($coach);
        $uploaded = $this->upload($second, ['team_id'=>$team->id])->assertCreated()->json('data.id');
        $response = $this->getJson('/api/player-videos')->assertOk()->assertJsonCount(2, 'data');
        $this->assertEqualsCanonicalizing([$shared, $uploaded], array_column($response->json('data'), 'id'));
        $this->getJson('/api/player-videos?player_id='.$second->id)->assertJsonCount(1, 'data');
        $this->login($otherCoach); $this->getJson('/api/player-videos')->assertJsonCount(0, 'data');
        $this->login($second); $this->getJson('/api/player-videos')->assertJsonCount(1, 'data');
        $this->login($coach);
        PlayerTeam::where('user_id', $first->id)->delete();
        $this->getJson('/api/player-videos')->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $uploaded);
        CoachTeam::where('coach_id', $coach->id)->delete();
        $this->getJson('/api/player-videos')->assertJsonCount(0, 'data');
    }

    public function test_thumbnails_require_current_access_even_when_cached(): void
    {
        Storage::fake('player_videos');
        $player = $this->actor('player'); $coach = $this->actor('coach'); $team = Team::factory()->create();
        $this->grantTeamAccess($player, $team); $this->grantTeamAccess($coach, $team);
        $this->login($player); $id = $this->upload($player)->assertCreated()->json('data.id');
        $poster = 'thumbnails/'.$id.'.jpg';
        Storage::disk('player_videos')->put($poster, 'private thumbnail');
        $share = $this->postJson("/api/player-videos/$id/shares", ['team_id'=>$team->id])->assertOk()->json('data.shares.0.id');
        $this->login($coach);
        $this->get("/api/player-videos/$id/thumbnail")->assertOk()->assertHeader('Content-Type', 'image/jpeg');
        $this->login($player); $this->deleteJson("/api/player-videos/$id/shares/$share")->assertNoContent();
        $this->login($coach); $this->getJson("/api/player-videos/$id/thumbnail")->assertNotFound();
        $this->login($player); $this->deleteJson("/api/player-videos/$id")->assertNoContent();
        Storage::disk('player_videos')->assertMissing($poster);
    }

    public function test_real_clip_upload_generates_a_private_thumbnail(): void
    {
        $probe = new \Symfony\Component\Process\Process([config('player_videos.ffmpeg_binary'), '-version']);
        try { $probe->run(); } catch (\Throwable $e) { $this->markTestSkipped('FFmpeg is not installed.'); }
        if (!$probe->isSuccessful()) $this->markTestSkipped('FFmpeg is not installed.');
        Storage::fake('player_videos');
        $file = tempnam(sys_get_temp_dir(), 'fmtrx-video-').'.mp4';
        try {
            $process = new \Symfony\Component\Process\Process([config('player_videos.ffmpeg_binary'), '-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=320x180:d=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-an', '-y', $file]);
            $process->setTimeout(20); $process->mustRun();
            $this->instance(\App\Services\Video\VideoDuration::class, new \App\Services\Video\VideoDuration);
            $player = $this->actor('player'); $this->login($player);
            $id = $this->upload($player, ['video'=>new UploadedFile($file, 'preview.mp4', 'video/mp4', null, true)])->assertCreated()->json('data.id');
            $this->get("/api/player-videos/$id/thumbnail")->assertOk()->assertHeader('Content-Type', 'image/jpeg');
            $path = Storage::disk('player_videos')->path('thumbnails/'.$id.'.jpg');
            $this->assertSame(640, getimagesize($path)[0]);
            $this->get("/api/player-videos/$id/thumbnail")->assertOk();
        } finally {
            @unlink($file); @unlink(substr($file, 0, -4));
        }
    }

}
