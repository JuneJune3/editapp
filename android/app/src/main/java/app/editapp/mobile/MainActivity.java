package app.editapp.mobile;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle state) {
        registerPlugin(EditAppNative.class);
        super.onCreate(state);
        if (Updater.auto(this)) Updater.plan(this);
    }
    @Override
    public void onStart() { super.onStart(); Updater.back(this); }
    @Override
    public void onStop() { super.onStop(); Updater.left(this); }
}
