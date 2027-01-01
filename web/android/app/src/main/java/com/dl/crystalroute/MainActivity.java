package com.dl.crystalroute;

import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebView;

import androidx.core.graphics.Insets;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;

/**
 * 沉浸式全屏：
 * - 隐藏状态栏与导航栏（上滑可从边缘临时呼出系统栏，随后自动隐藏）
 * - 画面延伸进刘海/挖孔区域（SHORT_EDGES）
 * - 把安全区 insets 以 CSS 变量（--sa-*）注入页面，HUD 按变量避让
 */
public class MainActivity extends BridgeActivity {
  private int insetLeft = 0;
  private int insetTop = 0;
  private int insetRight = 0;
  private int insetBottom = 0;

  @Override
  public void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);

    WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      WindowManager.LayoutParams lp = getWindow().getAttributes();
      lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
      getWindow().setAttributes(lp);
    }

    View decor = getWindow().getDecorView();
    decor.setOnApplyWindowInsetsListener((v, windowInsets) -> {
      WindowInsetsCompat ci = WindowInsetsCompat.toWindowInsetsCompat(windowInsets);
      Insets in = ci.getInsets(
        WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
      );
      insetLeft = in.left;
      insetTop = in.top;
      insetRight = in.right;
      insetBottom = in.bottom;
      injectSafeArea();
      return windowInsets;
    });

    hideSystemBars();
    decor.requestApplyInsets();
  }

  @Override
  public void onWindowFocusChanged(boolean hasFocus) {
    super.onWindowFocusChanged(hasFocus);
    if (hasFocus) {
      hideSystemBars();
      getWindow().getDecorView().requestApplyInsets();
    }
  }

  @Override
  public void onResume() {
    super.onResume();
    hideSystemBars();
    injectSafeArea();
  }

  private void hideSystemBars() {
    WindowInsetsControllerCompat controller =
      WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
    if (controller == null) return;
    controller.setSystemBarsBehavior(
      WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
    );
    controller.hide(WindowInsetsCompat.Type.systemBars());
  }

  private void injectSafeArea() {
    Bridge bridge = getBridge();
    if (bridge == null) return;
    WebView webView = bridge.getWebView();
    if (webView == null) return;
    float density = getResources().getDisplayMetrics().density;
    if (density <= 0) density = 1;
    String js =
      "(function(){var s=document.documentElement.style;" +
      "s.setProperty('--sa-left','" + (insetLeft / density) + "px');" +
      "s.setProperty('--sa-top','" + (insetTop / density) + "px');" +
      "s.setProperty('--sa-right','" + (insetRight / density) + "px');" +
      "s.setProperty('--sa-bottom','" + (insetBottom / density) + "px');" +
      "})();";
    final String code = js;
    webView.post(() -> webView.evaluateJavascript(code, null));
  }
}
