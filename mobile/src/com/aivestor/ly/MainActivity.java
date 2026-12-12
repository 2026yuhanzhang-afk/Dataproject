package com.aivestor.ly;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.text.InputType;
import android.view.Gravity;
import android.view.Menu;
import android.view.MenuItem;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.DownloadListener;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONObject;

public class MainActivity extends Activity {
    private static final int REQ_FILE = 1001;
    private static final int REQ_LOCATION = 1002;
    private WebView web;
    private FrameLayout root;
    private LinearLayout setup;
    private SharedPreferences prefs;
    private ValueCallback<Uri[]> fileCallback;
    private GeolocationPermissions.Callback geoCallback;
    private String geoOrigin;
    private boolean pendingNativeLocation;
    private boolean nativeLocationRequested;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        prefs = getSharedPreferences("aivestor", Context.MODE_PRIVATE);

        root = new FrameLayout(this);
        setContentView(root);

        web = new WebView(this);
        web.setBackgroundColor(Color.WHITE);
        web.addJavascriptInterface(new NativeBridge(), "AivestorNative");
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setSupportZoom(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        s.setGeolocationEnabled(true);
        s.setUserAgentString(s.getUserAgentString() + " AivestorLY/1.0");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                if (url.startsWith("http://") || url.startsWith("https://")) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); } catch (Exception ignored) { }
                return true;
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED) {
                    callback.invoke(origin, true, false);
                    return;
                }
                geoOrigin = origin;
                geoCallback = callback;
                requestPermissions(new String[]{
                    Manifest.permission.ACCESS_FINE_LOCATION,
                    Manifest.permission.ACCESS_COARSE_LOCATION
                }, REQ_LOCATION);
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                try {
                    Intent intent = params.createIntent();
                    startActivityForResult(intent, REQ_FILE);
                    return true;
                } catch (Exception e) {
                    fileCallback = null;
                    return false;
                }
            }
        });

        web.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(String url, String userAgent, String contentDisposition, String mimeType, long contentLength) {
                try {
                    Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                    startActivity(i);
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "下载失败：" + e.getMessage(), Toast.LENGTH_LONG).show();
                }
            }
        });

        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        buildSetup();

        String server = prefs.getString("server", "");
        if (server.length() > 0) {
            web.setVisibility(View.VISIBLE);
            web.loadUrl(server);
        } else {
            showSetup();
        }
    }

    private void buildSetup() {
        setup = new LinearLayout(this);
        setup.setOrientation(LinearLayout.VERTICAL);
        setup.setBackgroundColor(Color.WHITE);
        setup.setPadding(dp(28), dp(56), dp(28), dp(24));
        setup.setGravity(Gravity.CENTER_HORIZONTAL);

        TextView title = new TextView(this);
        title.setText("投行 AI 办公平台");
        title.setTextSize(22);
        title.setTextColor(Color.rgb(16, 35, 63));
        title.setGravity(Gravity.CENTER);
        setup.addView(title);

        TextView desc = new TextView(this);
        desc.setText("首次使用请填写平台服务器地址（与电脑在同一局域网），例如 http://192.168.1.10:3000");
        desc.setTextSize(13);
        desc.setTextColor(Color.rgb(120, 133, 154));
        desc.setGravity(Gravity.CENTER);
        desc.setPadding(0, dp(12), 0, dp(20));
        setup.addView(desc);

        final EditText input = new EditText(this);
        input.setHint("http://192.168.1.10:3000");
        input.setSingleLine(true);
        input.setInputType(InputType.TYPE_TEXT_VARIATION_URI);
        String saved = prefs.getString("server", "");
        input.setText(saved.length() > 0 ? saved : "http://192.168.1.10:3000");
        setup.addView(input, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        Button save = new Button(this);
        save.setText("保存并连接");
        setup.addView(save, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        save.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                String url = input.getText().toString().trim();
                if (!url.startsWith("http://") && !url.startsWith("https://")) url = "http://" + url;
                url = url.replaceAll("/+$", "");
                prefs.edit().putString("server", url).apply();
                setup.setVisibility(View.GONE);
                web.setVisibility(View.VISIBLE);
                web.loadUrl(url);
            }
        });

        root.addView(setup, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private void showSetup() {
        web.setVisibility(View.GONE);
        setup.setVisibility(View.VISIBLE);
    }

    private int dp(int v) {
        return (int) (v * getResources().getDisplayMetrics().density);
    }

    @Override
    public boolean onCreateOptionsMenu(Menu menu) {
        menu.add(0, 1, 0, "刷新");
        menu.add(0, 2, 1, "服务器设置");
        menu.add(0, 3, 2, "在浏览器打开");
        return true;
    }

    @Override
    public boolean onOptionsItemSelected(MenuItem item) {
        if (item.getItemId() == 1) {
            if (web.getVisibility() == View.VISIBLE) web.reload();
            return true;
        }
        if (item.getItemId() == 2) {
            showSetup();
            return true;
        }
        if (item.getItemId() == 3) {
            String url = prefs.getString("server", "");
            if (url.length() > 0) {
                try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); } catch (Exception ignored) { }
            }
            return true;
        }
        return super.onOptionsItemSelected(item);
    }

    private class NativeBridge {
        @JavascriptInterface
        public void getLocation() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    requestNativeLocation();
                }
            });
        }
    }

    private void requestNativeLocation() {
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            pendingNativeLocation = true;
            requestPermissions(new String[]{
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.ACCESS_COARSE_LOCATION
            }, REQ_LOCATION);
            return;
        }
        LocationManager lm = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        String provider = null;
        try {
            if (lm.isProviderEnabled(LocationManager.GPS_PROVIDER)) provider = LocationManager.GPS_PROVIDER;
            else if (lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) provider = LocationManager.NETWORK_PROVIDER;
        } catch (Exception ignored) { }
        if (provider == null) {
            sendNativeLocationError("请打开手机定位服务后重试");
            return;
        }
        try {
            Location last = lm.getLastKnownLocation(provider);
            if (last != null && System.currentTimeMillis() - last.getTime() < 120000) {
                sendNativeLocation(last);
                return;
            }
            if (Build.VERSION.SDK_INT >= 30) {
                lm.getCurrentLocation(provider, null, getMainExecutor(), new java.util.function.Consumer<Location>() {
                    @Override
                    public void accept(Location location) {
                        if (location != null) sendNativeLocation(location);
                        else sendNativeLocationError("无法获取定位，请检查网络或 GPS");
                    }
                });
            } else {
                nativeLocationRequested = true;
                lm.requestSingleUpdate(provider, new LocationListener() {
                    @Override
                    public void onLocationChanged(Location location) {
                        nativeLocationRequested = false;
                        if (location != null) sendNativeLocation(location);
                        else sendNativeLocationError("无法获取定位，请检查网络或 GPS");
                    }

                    @Override
                    public void onStatusChanged(String provider, int status, Bundle extras) { }

                    @Override
                    public void onProviderEnabled(String provider) { }

                    @Override
                    public void onProviderDisabled(String provider) {
                        if (nativeLocationRequested) {
                            nativeLocationRequested = false;
                            sendNativeLocationError("手机定位服务已关闭，请开启后重试");
                        }
                    }
                }, null);
            }
        } catch (SecurityException e) {
            sendNativeLocationError("未获得定位权限，无法打卡");
        } catch (Exception e) {
            sendNativeLocationError("无法获取定位：" + e.getMessage());
        }
    }

    private void sendNativeLocation(Location location) {
        final String js = "window.__aivestorLocation&&window.__aivestorLocation("
            + location.getLatitude() + "," + location.getLongitude() + ","
            + Math.round(location.getAccuracy()) + ",null);";
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                web.evaluateJavascript(js, null);
            }
        });
    }

    private void sendNativeLocationError(final String message) {
        final String js = "window.__aivestorLocation&&window.__aivestorLocation(null,null,null,"
            + JSONObject.quote(message) + ");";
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                web.evaluateJavascript(js, null);
            }
        });
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_FILE) {
            if (fileCallback != null) {
                Uri[] result = null;
                if (resultCode == RESULT_OK && data != null) {
                    if (data.getClipData() != null) {
                        int n = data.getClipData().getItemCount();
                        result = new Uri[n];
                        for (int i = 0; i < n; i++) result[i] = data.getClipData().getItemAt(i).getUri();
                    } else if (data.getData() != null) {
                        result = new Uri[]{data.getData()};
                    }
                }
                fileCallback.onReceiveValue(result);
                fileCallback = null;
            }
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_LOCATION) {
            boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            if (geoCallback != null) {
                geoCallback.invoke(geoOrigin, granted, false);
                geoCallback = null;
                geoOrigin = null;
            }
            if (pendingNativeLocation) {
                pendingNativeLocation = false;
                if (granted) {
                    requestNativeLocation();
                } else {
                    sendNativeLocationError("未获得定位权限，无法打卡");
                }
            }
            if (!granted) Toast.makeText(this, "未获得定位权限，无法打卡", Toast.LENGTH_LONG).show();
        }
    }

    @Override
    public void onBackPressed() {
        if (web.getVisibility() == View.VISIBLE && web.canGoBack()) {
            web.goBack();
            return;
        }
        super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
