#import "AppDelegate.h"

#import <RCTRootViewFactory.h>
#import <React/RCTConstants.h>
#import <React/RCTLinkingManager.h>
#import <RNKakaoLogins.h>
#import <RNSplashScreen.h>

@interface SceneDelegate : UIResponder <UIWindowSceneDelegate>
@property (nonatomic, strong) UIWindow *window;
@end

@implementation SceneDelegate

- (void)scene:(UIScene *)scene
    willConnectToSession:(UISceneSession *)session
                 options:(UISceneConnectionOptions *)connectionOptions
{
  if (![scene isKindOfClass:[UIWindowScene class]]) {
    return;
  }

  AppDelegate *appDelegate = (AppDelegate *)UIApplication.sharedApplication.delegate;
  UIView *rootView = [appDelegate.rootViewFactory viewWithModuleName:appDelegate.moduleName
                                                  initialProperties:appDelegate.initialProps
                                                      launchOptions:[self reactLaunchOptions:connectionOptions]];
  UIViewController *rootViewController = [appDelegate createRootViewController];
  [appDelegate setRootView:rootView toRootViewController:rootViewController];

  // Reuse the launch storyboard until JS has laid out and loaded its splash image.
  UIStoryboard *storyboard = [UIStoryboard storyboardWithName:@"SplashScreen" bundle:nil];
  UIView *splashView = [storyboard instantiateInitialViewController].view;
  if (splashView) {
    [RNSplashScreen showSplashView:splashView inRootView:rootView];
  }

  self.window = [[UIWindow alloc] initWithWindowScene:(UIWindowScene *)scene];
  self.window.rootViewController = rootViewController;
  appDelegate.window = self.window;
  [self.window makeKeyAndVisible];
}

- (NSDictionary *)reactLaunchOptions:(UISceneConnectionOptions *)options
{
  NSMutableDictionary *launchOptions = [NSMutableDictionary new];
  for (UIOpenURLContext *context in options.URLContexts) {
    if ([RNKakaoLogins isKakaoTalkLoginUrl:context.URL]) {
      [RNKakaoLogins handleOpenUrl:context.URL];
    } else if (!launchOptions[UIApplicationLaunchOptionsURLKey]) {
      launchOptions[UIApplicationLaunchOptionsURLKey] = context.URL;
    }
  }

  for (NSUserActivity *activity in options.userActivities) {
    if ([activity.activityType isEqualToString:NSUserActivityTypeBrowsingWeb] && activity.webpageURL) {
      // RCTLinkingManager in RN 0.77 reads the initial Universal Link from these keys.
      launchOptions[UIApplicationLaunchOptionsUserActivityDictionaryKey] = @{
        UIApplicationLaunchOptionsUserActivityTypeKey: activity.activityType,
        @"UIApplicationLaunchOptionsUserActivityKey": activity,
      };
      break;
    }
  }
  return launchOptions;
}

- (void)scene:(UIScene *)scene openURLContexts:(NSSet<UIOpenURLContext *> *)URLContexts
{
  for (UIOpenURLContext *context in URLContexts) {
    if ([RNKakaoLogins isKakaoTalkLoginUrl:context.URL]) {
      [RNKakaoLogins handleOpenUrl:context.URL];
    } else {
      [RCTLinkingManager application:UIApplication.sharedApplication openURL:context.URL options:@{}];
    }
  }
}

- (void)scene:(UIScene *)scene continueUserActivity:(NSUserActivity *)userActivity
{
  [RCTLinkingManager application:UIApplication.sharedApplication
                   continueUserActivity:userActivity
                     restorationHandler:^(__unused NSArray<id<UIUserActivityRestoring>> *objects) {}];
}

- (void)windowScene:(UIWindowScene *)windowScene
    didUpdateCoordinateSpace:(id<UICoordinateSpace>)previousCoordinateSpace
        interfaceOrientation:(UIInterfaceOrientation)previousInterfaceOrientation
             traitCollection:(UITraitCollection *)previousTraitCollection
{
  [[NSNotificationCenter defaultCenter] postNotificationName:RCTWindowFrameDidChangeNotification object:self];
}

@end
