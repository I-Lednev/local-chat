package com.cleanlink.client;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.Context;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.util.Log;
import android.view.KeyEvent;
import android.view.ViewGroup;
import android.webkit.DownloadListener;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONObject;

import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.util.ArrayList;
import java.util.Enumeration;
import java.util.List;

/**
 * Клиент для Android TV / Google TV. Своего сервера нет: находит телефон
 * в сети и показывает его интерфейс. Без телефона не работает — так и задумано.
 */
public class TvClientActivity extends Activity {
    static final String TAG = "CleanLinkTV";
    static final int DISCOVERY_PORT = 8099;

    WebView web;
    SharedPreferences prefs;
    final Handler ui = new Handler(Looper.getMainLooper());
    String base = "";
    boolean connected = false;
    boolean discovering = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        prefs = getSharedPreferences("client", MODE_PRIVATE);

        FrameLayout root = new FrameLayout(this);
        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        try { s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW); } catch (Throwable ignored) { }

        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                connected = true;
            }

            @Override
            public void onReceivedError(WebView view, int errorCode, String description, String failingUrl) {
                if (failingUrl != null && base.length() > 0 && failingUrl.startsWith(base)) {
                    connected = false;
                    showSearching("Телефон не отвечает");
                }
            }
        });

        web.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(String url, String userAgent, String contentDisposition,
                                        String mimeType, long contentLength) {
                download(url, mimeType);
            }
        });

        base = prefs.getString("server", "");
        if (base.length() > 0) {
            load(base);
        } else {
            showSearching("Ищу телефон в сети…");
        }

        ui.postDelayed(new Runnable() {
            public void run() {
                if (!connected) discover();
                ui.postDelayed(this, 4000);
            }
        }, 400);
    }

    void load(String b) {
        base = b;
        connected = false;
        web.loadUrl(b + "/");
    }

    void showSearching(String note) {
        String html = "<!doctype html><html><head><meta charset='utf-8'>"
                + "<meta name='viewport' content='width=device-width,initial-scale=1'>"
                + "<style>html,body{height:100%;margin:0;background:radial-gradient(900px 500px at 50% -10%,#14202e,#0b0f14 60%);"
                + "color:#e7edf4;font:20px/1.5 system-ui,'Segoe UI',Roboto,Arial,sans-serif;display:grid;place-items:center}"
                + ".b{text-align:center;max-width:640px;padding:24px}.v{width:56px;height:56px;margin:0 auto 18px;border-radius:50%;"
                + "border:4px solid #24303f;border-top-color:#4c9aff;animation:s 1s linear infinite}@keyframes s{to{transform:rotate(360deg)}}"
                + "h1{font-size:26px;margin:0 0 10px}p{color:#8b98a8;margin:0 0 6px}.u{font-family:Consolas,monospace;color:#bcd3ee;font-size:16px}"
                + ".h{margin-top:16px;color:#6f7d8d;font-size:15px}</style></head><body><div class='b'>"
                + "<div class='v'></div><h1>CleanLink</h1>"
                + "<p>__NOTE__</p>"
                + (base.length() > 0 ? "<p class='u'>" + base + "</p>" : "")
                + "<div class='h'>Телефон должен быть включён и в той же Wi-Fi сети.<br>"
                + "Нажмите OK на пульте, чтобы ввести адрес вручную.</div></div></body></html>";
        html = html.replace("__NOTE__", note == null ? "Ищу телефон в сети…" : note);
        web.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
    }

    void discover() {
        if (discovering) return;
        discovering = true;
        new Thread(new Runnable() {
            public void run() {
                DatagramSocket sock = null;
                try {
                    sock = new DatagramSocket();
                    sock.setBroadcast(true);
                    sock.setSoTimeout(1500);
                    byte[] msg = "LOCALCHAT?".getBytes("UTF-8");
                    List<InetAddress> targets = new ArrayList<InetAddress>();
                    try {
                        Enumeration<NetworkInterface> ifs = NetworkInterface.getNetworkInterfaces();
                        while (ifs != null && ifs.hasMoreElements()) {
                            NetworkInterface ni = ifs.nextElement();
                            if (!ni.isUp() || ni.isLoopback()) continue;
                            for (InterfaceAddress ia : ni.getInterfaceAddresses()) {
                                if (ia.getBroadcast() != null) targets.add(ia.getBroadcast());
                            }
                        }
                    } catch (Exception ignored) { }
                    try { targets.add(InetAddress.getByName("255.255.255.255")); } catch (Exception ignored) { }

                    for (InetAddress a : targets) {
                        try { sock.send(new DatagramPacket(msg, msg.length, a, DISCOVERY_PORT)); } catch (Exception ignored) { }
                    }

                    byte[] buf = new byte[4096];
                    DatagramPacket p = new DatagramPacket(buf, buf.length);
                    sock.receive(p);
                    JSONObject o = new JSONObject(new String(buf, 0, p.getLength(), "UTF-8"));
                    int port = o.optInt("port", 80);
                    String ip = p.getAddress().getHostAddress();
                    final String url = "http://" + ip + (port == 80 ? "" : ":" + port);
                    prefs.edit().putString("server", url).apply();
                    ui.post(new Runnable() {
                        public void run() {
                            connected = false;
                            base = url;
                            web.loadUrl(url + "/");
                        }
                    });
                } catch (Exception e) {
                    Log.w(TAG, "discover: " + e);
                } finally {
                    if (sock != null) sock.close();
                    discovering = false;
                }
            }
        }).start();
    }

    void download(String url, String mime) {
        try {
            String name = url.substring(url.lastIndexOf('/') + 1);
            try {
                name = java.net.URLDecoder.decode(name, "UTF-8");
            } catch (Exception ignored) { }
            if (name.length() > 80) name = name.substring(name.length() - 80);
            DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
            req.setMimeType(mime);
            req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
            DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
            dm.enqueue(req);
            Toast.makeText(this, "Скачивается: " + name, Toast.LENGTH_SHORT).show();
        } catch (Exception e) {
            Toast.makeText(this, "Не удалось скачать", Toast.LENGTH_SHORT).show();
        }
    }

    void askAddress() {
        final EditText ed = new EditText(this);
        ed.setInputType(InputType.TYPE_CLASS_TEXT);
        ed.setHint("http://192.168.1.5");
        ed.setText(base);
        new AlertDialog.Builder(this)
                .setTitle("Адрес телефона")
                .setView(ed)
                .setPositiveButton("Подключиться", new DialogInterface.OnClickListener() {
                    public void onClick(DialogInterface d, int w) {
                        String v = ed.getText().toString().trim();
                        if (v.length() == 0) return;
                        if (!v.startsWith("http://") && !v.startsWith("https://")) v = "http://" + v;
                        v = v.replaceAll("/+$", "");
                        prefs.edit().putString("server", v).apply();
                        load(v);
                    }
                })
                .setNegativeButton("Отмена", null)
                .show();
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_MENU || (keyCode == KeyEvent.KEYCODE_DPAD_CENTER && !connected)) {
            askAddress();
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack() && connected) web.goBack();
        else super.onBackPressed();
    }
}
