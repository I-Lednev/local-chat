package com.localchat.app;

import android.content.Context;
import android.content.SharedPreferences;

/**
 * Общие хранилища для экрана и фонового сервиса: заметки и чаты должны быть
 * одни и те же, иначе сервер и интерфейс разойдутся.
 */
final class AppCtx {
    private static ChatStore chatStore;
    private static NotesStore notesStore;
    private static SharedPreferences sharedPrefs;
    private static Context appContext;

    private AppCtx() {
    }

    static synchronized void init(Context context) {
        if (appContext == null) {
            appContext = context.getApplicationContext();
            sharedPrefs = appContext.getSharedPreferences("localchat", Context.MODE_PRIVATE);
            chatStore = new ChatStore(appContext);
            notesStore = new NotesStore(appContext);
        }
    }

    static ChatStore chat() {
        return chatStore;
    }

    static NotesStore notes() {
        return notesStore;
    }

    static SharedPreferences prefs() {
        return sharedPrefs;
    }

    static Context context() {
        return appContext;
    }
}
