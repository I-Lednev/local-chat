package com.localchat.app;

import android.content.res.AssetManager;

import java.io.File;

/**
 * Всё, что нужно мини-серверу от приложения. Реализуется и Activity,
 * и фоновым сервисом — сервер живёт в сервисе, поэтому не зависит от экрана.
 */
public interface ServerHost {
    ChatStore chat();

    NotesStore notes();

    String pinCode();

    File chatFilesDir();

    String phoneServerInfoJson();

    String phoneManifestJson();

    AssetManager assets();

    /** Путь к собственному APK (для раздачи установщика на ТВ), может быть null. */
    String ownApkPath();
}
