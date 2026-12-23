// Folds, opens or turns the iPhone Duo simulator. Runs inside it: xcrun simctl spawn <udid> fold hinge 180
//   fold hinge <0 to 180>        fold turn <portrait|pud|landscape-left|landscape-right>
// Apple has no command for this. Xcode's Device Hub sends the simulator a small vendor-defined input event when its hinge
// slider or orientation picker moves; this sends the same one. A third word picks how it is packed (binary, xml or cf).
#import <Foundation/Foundation.h>
#include <dlfcn.h>
#include <mach/mach_time.h>

typedef CFTypeRef (*MakeEvent)(CFAllocatorRef, uint64_t, uint32_t, uint32_t, uint32_t, const uint8_t *, CFIndex, uint32_t);
typedef CFTypeRef (*MakeClient)(CFAllocatorRef);
typedef void (*Send)(CFTypeRef, CFTypeRef);
typedef CFDataRef (*Pack)(CFTypeRef, CFOptionFlags);

int main(int argc, char **argv) {
    @autoreleasepool {
        if (argc < 3) { fprintf(stderr, "fold hinge <angle> | fold turn <way>\n"); return 2; }
        BOOL hinge = strcmp(argv[1], "hinge") == 0;
        NSString *packing = argc > 3 ? @(argv[3]) : @"binary";
        NSDictionary *what = @{
            @"provider": @"com.apple.Virtualization",
            @"source": hinge ? @"hinge-slider-control" : @"orientation-picker-control",
            @"type": hinge ? @"range" : @"enum",
            @"value": hinge ? (id)@(atof(argv[2])) : (id)@(argv[2]),
        };
        void *kit = dlopen("/System/Library/Frameworks/IOKit.framework/IOKit", RTLD_NOW);
        if (!kit) { fprintf(stderr, "no IOKit: %s\n", dlerror()); return 3; }
        MakeEvent make = (MakeEvent)dlsym(kit, "IOHIDEventCreateVendorDefinedEvent");
        MakeClient client = (MakeClient)dlsym(kit, "IOHIDEventSystemClientCreate");
        Send send = (Send)dlsym(kit, "IOHIDEventSystemClientDispatchEvent");
        Pack pack = (Pack)dlsym(kit, "IOCFSerialize");
        fprintf(stderr, "make %d client %d send %d pack %d\n", make != NULL, client != NULL, send != NULL, pack != NULL);
        if (!make || !client || !send) return 4;
        NSData *data;
        if ([packing isEqual:@"cf"]) { if (!pack) return 5; data = CFBridgingRelease(pack((__bridge CFTypeRef)what, 1)); }
        else if ([packing isEqual:@"cfxml"]) { if (!pack) return 5; data = CFBridgingRelease(pack((__bridge CFTypeRef)what, 0)); }
        else data = [NSPropertyListSerialization dataWithPropertyList:what format:[packing isEqual:@"xml"] ? NSPropertyListXMLFormat_v1_0 : NSPropertyListBinaryFormat_v1_0 options:0 error:nil];
        CFTypeRef system = client(kCFAllocatorDefault);
        CFTypeRef event = make(kCFAllocatorDefault, mach_absolute_time(), 0xFF61, 0x5B, 0, data.bytes, (CFIndex)data.length, 0);
        fprintf(stderr, "system %d event %d bytes %lu\n", system != NULL, event != NULL, (unsigned long)data.length);
        if (!system || !event) return 6;
        send(system, event);
        [[NSRunLoop currentRunLoop] runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.7]];
    }
    return 0;
}
