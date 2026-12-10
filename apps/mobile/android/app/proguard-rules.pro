# OneChatApp Android R8 / ProGuard rules
-keepattributes JavascriptInterface,*Annotation*,Signature,InnerClasses,EnclosingMethod,SourceFile,LineNumberTable

# Keep all OneChatApp native classes, Capacitor plugin methods, and JS bridge classes
-keep class io.onechatapp.mobile.** { *; }

# Keep Capacitor runtime and annotated plugin classes/methods
-keep class com.getcapacitor.** { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keepclassmembers class * {
    @com.getcapacitor.PluginMethod <methods>;
    @com.getcapacitor.annotation.ActivityCallback <methods>;
    @com.getcapacitor.annotation.PermissionCallback <methods>;
}

# Keep WebView @JavascriptInterface methods
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# Keep AndroidX WebKit multi-profile reflection hooks safe
-dontwarn androidx.webkit.**
-keep class androidx.webkit.** { *; }
