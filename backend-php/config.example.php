<?php
declare(strict_types=1);

/**
 * Konfigurační šablona pro Vet360 PHP 8.1+ REST API na sdíleném webhostingu (FTP + MySQL).
 * Zkopírujte tento soubor do `api/config.php` a doplňte své údaje z administrace hostingu.
 * Soubor `config.php` NIKDY nenahrávejte do veřejného Git repozitáře.
 */
return [
    // Připojení k MySQL / MariaDB databázi
    'db_host' => '127.0.0.1',
    'db_port' => 3306,
    'db_name' => 'vet360_db',
    'db_user' => 'vet360_user',
    'db_pass' => 'DOPLNIT_SILNE_HESLO_DATABAZE',

    // Bezpečnostní tajný klíč pro podpisy tokenů (min. 32 náhodných znaků!)
    // Vygenerujte např. v PowerShellu: [Convert]::ToHexString((1..32 | ForEach-Object { Get-Random -Maximum 256 }))
    'jwt_secret' => 'ZMENTE_TENTO_KLICE_NA_NAHODNY_RETEZEC_MIN_32_ZNAKU',

    // Prostředí: 'production' | 'development'
    'app_env' => 'production',

    // Povolené domény pro CORS (prázdné pole = pouze stejný původ / same-origin)
    'cors_origins' => [
        // 'https://vase-klinika.cz',
        // 'https://www.vase-klinika.cz',
    ],

    // Složka pro dočasné soubory / přílohy (mimo přímé spouštění PHP)
    'uploads_dir' => __DIR__ . '/uploads',

    // Volitelný klíč pro placený AI modul M11 (Gemini 2.5 Flash); bez něj běží deterministický režim
    'gemini_api_key' => '',
];
