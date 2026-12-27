<?php
return [
    // Requires ffprobe (FFmpeg) on every upload-serving host.
    'ffmpeg_binary' => env('FFMPEG_BINARY', 'ffmpeg'),
    'ffprobe_binary' => env('FFPROBE_BINARY', 'ffprobe'),
];
