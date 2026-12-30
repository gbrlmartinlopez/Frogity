package app.frogity.reader;

import android.os.Bundle;
import android.webkit.WebSettings;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        IncomingPlugin.setLaunchIntent(getIntent());
        registerPlugin(IconPlugin.class);
        registerPlugin(IncomingPlugin.class);
        registerPlugin(ListenPlugin.class);
        registerPlugin(VoicePlugin.class);
        registerPlugin(WidgetPlugin.class);
        registerPlugin(WorkPlugin.class);
        super.onCreate(savedInstanceState);
        WidgetPlugin.handle(getIntent());
        // Let the page choose its own layout width (the app scales its interface to fit).
        WebSettings s = getBridge().getWebView().getSettings();
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setSupportZoom(true);
        s.setBuiltInZoomControls(true);
        s.setDisplayZoomControls(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        // Android enlarges every letter in the page by the phone's own font size, and never draws one under 8 px. On an original page
        // the words you select lie in an invisible layer over the picture: enlarged, they no longer lie on the printed ones, and
        // holding a word marked its neighbour. The page scales itself by the phone's font size instead, all of it
        // together (Incoming.fontScale, main.tsx).
        s.setTextZoom(100);
        s.setMinimumFontSize(1);
        s.setMinimumLogicalFontSize(1);
    }

    @Override
    protected void onNewIntent(android.content.Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        WidgetPlugin.handle(intent);
    }
}
