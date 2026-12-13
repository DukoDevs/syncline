package dev.syncline.sqlite;

import com.facebook.react.BaseReactPackage;
import com.facebook.react.ReactPackage;
import com.facebook.react.bridge.NativeModule;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.module.model.ReactModuleInfo;
import com.facebook.react.module.model.ReactModuleInfoProvider;
import java.util.Collections;

// Autolinking reads this file as text, and in React Native 0.76 it does not know BaseReactPackage.
// So name the ReactPackage interface here, although BaseReactPackage already has it.
public class SynclineSqlitePackage extends BaseReactPackage implements ReactPackage {
  @Override
  public NativeModule getModule(String name, ReactApplicationContext context) {
    return name.equals(SynclineSqliteModule.NAME) ? new SynclineSqliteModule(context) : null;
  }

  @Override
  public ReactModuleInfoProvider getReactModuleInfoProvider() {
    return () ->
        Collections.singletonMap(
            SynclineSqliteModule.NAME,
            new ReactModuleInfo(SynclineSqliteModule.NAME, SynclineSqliteModule.NAME, false, false, false, true));
  }
}
