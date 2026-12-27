<?php
namespace App\Services\Video;

use App\Models\PlayerVideo;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Symfony\Component\Process\Process;

class VideoThumbnail
{
    public function path(PlayerVideo $video): string
    {
        $disk = Storage::disk('player_videos');
        abort_unless($disk->exists($video->path), 404);
        $poster = 'thumbnails/'.$video->id.'.jpg';
        if ($disk->exists($poster)) return $disk->path($poster);
        $disk->makeDirectory('thumbnails');
        $temporary = 'thumbnails/'.Str::uuid().'.jpg';
        $process = new Process([config('player_videos.ffmpeg_binary', 'ffmpeg'), '-v', 'error',
            '-protocol_whitelist', 'file,pipe', '-i', $disk->path($video->path), '-frames:v', '1',
            '-vf', 'scale=640:-2', '-an', '-threads', '1', '-q:v', '3', '-y', $disk->path($temporary)]);
        $process->setTimeout(20);
        try {
            $process->mustRun();
            abort_unless($disk->exists($temporary) && $disk->size($temporary) > 0, 503, 'Preview unavailable. You can still play the video.');
            abort_unless($disk->move($temporary, $poster), 503, 'Preview unavailable. You can still play the video.');
            return $disk->path($poster);
        } catch (\Symfony\Component\Process\Exception\ExceptionInterface $e) {
            report($e);
            abort(503, 'Preview unavailable. You can still play the video.');
        } finally {
            $disk->delete($temporary);
        }
    }
}
