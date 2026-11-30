# R8 rules for the release build (minifyEnabled true).
#
# Capacitor keeps its plugin classes and @PluginMethod methods through the consumer rules
# in capacitor-android, which covers BillingPlugin and ProximityPlugin. Play Billing,
# kotlinx.coroutines and Wire ship their own consumer rules. The proximity AARs ship
# none; the app only calls them directly and they use no reflection.

# Capacitor reads @CapacitorPlugin(permissions = [@Permission ...]) at runtime. R8 full mode
# (AGP 8 default) drops annotations whose types are not kept; ProximityPlugin then crashed
# with an NPE in Plugin.getPermissionStates() on the release build only.
-keepattributes RuntimeVisibleAnnotations,AnnotationDefault
-keep @interface com.getcapacitor.annotation.** { *; }
-keep @interface com.getcapacitor.PluginMethod { *; }

# Readable crash stacks with mapping.txt, without exposing source file names.
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile
