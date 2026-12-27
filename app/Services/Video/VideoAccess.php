<?php
namespace App\Services\Video;

use App\Models\{CoachTeam, PlayerTeam, PlayerVideo, User};

final class VideoAccess
{
    public function playerTeams(string $playerId)
    {
        return PlayerTeam::where('user_id', $playerId)->where('actual', true)->whereHas('team')->pluck('team_id');
    }
    public function coachTeams(string $coachId)
    {
        return CoachTeam::where('coach_id', $coachId)->whereHas('team')->pluck('team_id');
    }
    public function roster(User $coach, string $playerId, string $teamId): bool
    {
        return $coach->type === 'coach' && $this->coachTeams($coach->id)->contains($teamId)
            && $this->playerTeams($playerId)->contains($teamId)
            && User::whereKey($playerId)->where('type', 'player')->exists();
    }
    public function library(User $viewer)
    {
        $query = PlayerVideo::whereIn('player_id', User::where('type', 'player')->select('id'));
        if ($viewer->type === 'player') return $query->where('player_id', $viewer->id);
        abort_unless($viewer->type === 'coach', 403);
        return $query->whereHas('shares', fn ($share) => $share
            ->whereIn('team_id', $this->coachTeams($viewer->id))
            ->where(fn ($target) => $target->whereNull('coach_id')->orWhere('coach_id', $viewer->id))
            ->whereExists(fn ($membership) => $membership->selectRaw('1')->from('player_teams')
                ->whereColumn('player_teams.team_id', 'player_video_shares.team_id')
                ->whereColumn('player_teams.user_id', 'player_videos.player_id')
                ->where('player_teams.actual', true)->whereNull('player_teams.deleted_at')));
    }
    public function videos(User $viewer, string $playerId)
    {
        abort_unless(User::whereKey($playerId)->where('type', 'player')->exists(), 404);
        abort_unless($viewer->type === 'coach' || ($viewer->type === 'player' && $viewer->id === $playerId), 403);
        return $this->library($viewer)->where('player_id', $playerId);
    }
    public function view(User $viewer, PlayerVideo $video): void
    {
        abort_unless(User::whereKey($video->player_id)->where('type', 'player')->exists()
            && $this->videos($viewer, $video->player_id)->whereKey($video->id)->exists(), 404);
    }
}
