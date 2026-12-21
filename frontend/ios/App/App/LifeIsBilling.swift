import Foundation
import Capacitor
import StoreKit

/// The one-time purchases, through the App Store (StoreKit 2) and nothing else. The iPhone's twin of
/// LifeIsBilling.java, with the same plugin name and the same two calls. The products:
///
///   unlock_life_is  "Unlock Life Is": unlocks Life Is on this phone.
///   trial_14_day    "14-day Trial", $0, on the iPhone and iPad only: starts the free trial. Apple asks for a trial to
///                   be offered this way (App Review guideline 3.1.1). Holding it never counts as the unlock.
///   add_windows     "Add the Windows version": lets the phone make a code for one Windows PC
///                   (frontend/src/device/pcCode.js). PAUSED (Dec 15, 2026): nothing offers it and it is
///                   not in the StoreKit file. The code below stays so it can come back.
///
/// All are non-consumable. Two calls reach the pages (frontend/src/device/unlock.js):
///
///   buy({ product })   "unlock", "trial" or "windows". Opens the App Store's own purchase sheet and answers
///                      { purchased: true } (or false if the person backed out). While it waits for approval
///                      (Ask to Buy) the answer is { purchased: false, pending: true }. For "trial", a yes also has
///                      trial_started: the day Apple first recorded it, as text ("2046-03-01T09:00:00.000Z").
///   query({ restore }) asks the App Store which purchases this Apple account holds, for "Restore my purchase"
///                      and the quiet re-check. Answers { purchased, windows }, and trial_started
///                      when the account holds the trial. With restore: true it first asks
///                      the App Store to sync (AppStore.sync(), which may ask the person to sign in).
///                      A refunded purchase carries a revocation date and is not counted, so its answer turns
///                      false and the pages lock again.
///
/// A purchase that finishes later sends the pages a "purchaseCompleted" event, as on Android, and they ask query() again.
///
/// If the App Store cannot be reached, the call is rejected (never answered false), so the pages keep what they
/// last knew. No server of ours is involved, and nothing about the person is sent by this code.
///
/// Not compiled or run yet (no Mac was available when this was written). See docs/iphone.md.
@objc(LifeIsBilling)
public class LifeIsBilling: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LifeIsBilling"
    public let jsName = "LifeIsBilling"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "query", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "buy", returnType: CAPPluginReturnPromise),
    ]

    /// The products' ids in App Store Connect. The unlock has the same id in Google Play Console; the trial is only here.
    static let unlockId = "unlock_life_is"
    static let trialId = "trial_14_day"
    static let windowsId = "add_windows"

    /// True while a purchase sheet is open (Android's waitingToBuy).
    private var buying = false
    private var updates: Task<Void, Never>?

    public override func load() {
        // Purchases that finish later (a parent approving, a slow payment) and refunds arrive here. Every one is
        // finished, so the App Store stops offering it again, and the pages are told to ask query() again.
        updates = Task.detached { [weak self] in
            for await update in Transaction.updates {
                if case .verified(let transaction) = update {
                    await transaction.finish()
                    self?.notifyListeners("purchaseCompleted", data: [:])
                }
            }
        }
    }

    deinit {
        updates?.cancel()
    }

    @objc func query(_ call: CAPPluginCall) {
        let restore = call.getBool("restore") ?? false
        Task {
            if restore {
                do {
                    try await AppStore.sync()
                } catch StoreKitError.userCancelled {
                    // The person declined to sign in; what this device already holds still counts below.
                } catch {
                    call.reject("The App Store could not be reached just now.")
                    return
                }
            }
            let owned = await self.ownedProducts()
            var answer: [String: Any] = [
                "purchased": owned[LifeIsBilling.unlockId] != nil,
                "windows": owned[LifeIsBilling.windowsId] != nil,
            ]
            if let began = owned[LifeIsBilling.trialId] {
                answer["trial_started"] = LifeIsBilling.text(began)
            }
            call.resolve(answer)
        }
    }

    @objc func buy(_ call: CAPPluginCall) {
        let wanted: String
        switch call.getString("product") ?? "unlock" {
        case "unlock": wanted = LifeIsBilling.unlockId
        case "trial": wanted = LifeIsBilling.trialId
        case "windows": wanted = LifeIsBilling.windowsId
        default:
            // Never guess: a name this does not know must not open the sheet for something that costs money.
            call.reject("The App Store does not list this purchase yet.")
            return
        }
        if buying {
            call.reject("A purchase is already open.")
            return
        }
        buying = true
        Task {
            defer { self.buying = false }
            // Already owned (a second phone, or a reinstall): answer yes without a second charge, or a second trial.
            if let first = await self.ownedProducts()[wanted] {
                call.resolve(LifeIsBilling.yes(wanted, first))
                return
            }
            let products: [Product]
            do {
                products = try await Product.products(for: [wanted])
            } catch {
                call.reject("The App Store could not be reached just now.")
                return
            }
            guard let product = products.first else {
                call.reject("The App Store does not list this purchase yet.")
                return
            }
            do {
                switch try await product.purchase() {
                case .success(let verification):
                    guard case .verified(let transaction) = verification else {
                        call.reject("The purchase did not go through.")
                        return
                    }
                    await transaction.finish()
                    if transaction.revocationDate == nil {
                        call.resolve(LifeIsBilling.yes(wanted, transaction.originalPurchaseDate))
                    } else {
                        call.resolve(["purchased": false])
                    }
                case .userCancelled:
                    call.resolve(["purchased": false])
                case .pending:
                    // Waiting for approval (for example, Ask to Buy): not bought yet.
                    call.resolve(["purchased": false, "pending": true])
                @unknown default:
                    call.reject("The purchase did not go through.")
                }
            } catch StoreKitError.userCancelled {
                call.resolve(["purchased": false])
            } catch {
                call.reject("The purchase did not go through.")
            }
        }
    }

    /// The answer to a purchase that went through. For the trial it has the day Apple first recorded it.
    private static func yes(_ product: String, _ first: Date) -> [String: Any] {
        var answer: [String: Any] = ["purchased": true]
        if product == trialId { answer["trial_started"] = text(first) }
        return answer
    }

    /// A day and time the way the pages keep them: "2046-03-01T09:00:00.000Z".
    private static func text(_ date: Date) -> String {
        let format = ISO8601DateFormatter()
        format.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return format.string(from: date)
    }

    /// Which of our products this Apple account holds right now, each with the day it was first bought. A refunded or
    /// revoked purchase is not listed.
    private func ownedProducts() async -> [String: Date] {
        var owned: [String: Date] = [:]
        for await entitlement in Transaction.currentEntitlements {
            guard case .verified(let transaction) = entitlement else { continue }
            if transaction.revocationDate != nil { continue }
            if [LifeIsBilling.unlockId, LifeIsBilling.trialId, LifeIsBilling.windowsId].contains(transaction.productID) {
                owned[transaction.productID] = transaction.originalPurchaseDate
            }
        }
        return owned
    }
}
