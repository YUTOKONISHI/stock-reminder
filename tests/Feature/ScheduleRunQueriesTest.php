<?php

use Illuminate\Support\Facades\DB;

test('実行するタスクが無い分の schedule:run は DB にクエリを投げない', function () {
    config(['cache.default' => 'database']);
    $this->travelTo(now('Asia/Tokyo')->setTime(13, 30));

    $queries = 0;
    DB::listen(function () use (&$queries) {
        $queries++;
    });

    $this->artisan('schedule:run')->assertSuccessful();

    expect($queries)->toBe(0);
});
