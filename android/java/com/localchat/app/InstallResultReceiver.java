package com.localchat.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.widget.Toast;

/** Результат установки через PackageInstaller. */
public class InstallResultReceiver extends BroadcastReceiver {
    public static final String ACTION = "com.localchat.app.INSTALL_RESULT";

    @Override
    public void onReceive(Context ctx, Intent intent) {
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, Integer.MIN_VALUE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirm != null) {
                confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                try {
                    ctx.startActivity(confirm);
                } catch (Exception ignored) {
                }
            }
        } else if (status == PackageInstaller.STATUS_SUCCESS) {
            // система сама перезапустит приложение
        } else {
            String msg = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
            try {
                Toast.makeText(ctx, "Обновление не установилось: " + msg, Toast.LENGTH_LONG).show();
            } catch (Exception ignored) {
            }
        }
    }
}
