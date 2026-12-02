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

    /** Установщик клиента для ТВ (assets/client.apk), может быть null. */
    java.io.InputStream clientApk();

    /** Открыть оригинал по content:// URI (файл-ссылка из галереи), null при ошибке. */
    java.io.InputStream openLinkedFile(String uri);

    // --- допуск устройств: вместо PIN владелец подтверждает подключение ---

    boolean deviceApproved(String id);

    /** Запрос доступа от нового устройства (true — появилось впервые). */
    boolean requestDevice(String id, String name);

    String pendingDevicesJson();

    boolean approveDevice(String id, boolean allow);

    // --- облачная сессия телефона: отдаётся одобренным веб-клиентам ---

    /** JSON вида {"token":"...","account":<object|null>}. */
    String cloudSessionJson();

    void setCloudSession(String token, String accountJson);

    void clearCloudSession();

    // --- активность удалённых клиентов: сервер может уснуть без них ---

    /** Отметить запрос от не-локального клиента (телефон/ПК в сети). */
    void noteRemoteRequest();

    /**
     * Запрос от не-локального клиента: обновить карту подключённых устройств.
     * id — X-Device-Id, ping — X-Client-Ping в мс (0, если не передан).
     */
    void noteClientRequest(String id, String name, String info, int ping);

    /** JSON для GET /api/clients: {"clients":[...],"pending":N,"server":{...}}. */
    String clientsJson();
}
