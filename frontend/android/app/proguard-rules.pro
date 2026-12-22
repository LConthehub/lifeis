# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# If your project uses WebView with JS, uncomment the following
# and specify the fully qualified class name to the JavaScript interface
# class:
#-keepclassmembers class fqcn.of.javascript.interface.for.webview {
#   public *;
#}

# Uncomment this to preserve the line number information for
# debugging stack traces.
#-keepattributes SourceFile,LineNumberTable

# If you keep the line number information, uncomment this to
# hide the original source file name.
#-renamesourcefileattribute SourceFile

# Life Is: R8 shrinking and renaming (Google Play asked for it).
# Capacitor finds plugin methods by annotation while the app runs, so keep them.
-keep @com.getcapacitor.annotation.CapacitorPlugin public class * { *; }
-keepclassmembers class * {
    @com.getcapacitor.PluginMethod public *;
    @android.webkit.JavascriptInterface public *;
}
-keep class living.lifeis.app.** { *; }
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod
# Readable crash reports in Play Console (upload mapping.txt with each release).
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile

# SQLCipher: its native library looks up these Java classes by name, so they must keep their names.
-keep class net.zetetic.** { *; }
-dontwarn net.zetetic.**
# The phone database plugin (uses SQLCipher through JNI).
-keep class com.getcapacitor.community.database.sqlite.** { *; }
# On-device AI plugin: MediaPipe and LiteRT load native code that finds Java classes by name.
-keep class ee.forgr.capgo_llm.** { *; }
-keep class com.google.mediapipe.** { *; }
-keep class com.google.ai.edge.litertlm.** { *; }
-keep class com.google.protobuf.** { *; }
-dontwarn com.google.mediapipe.**
-dontwarn com.google.ai.edge.litertlm.**
# Any class with native methods keeps its name and those methods.
-keepclasseswithmembernames,includedescriptorclasses class * {
    native <methods>;
}
