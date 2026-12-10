package com.autoassembler.studio;

import android.app.Activity;
import android.app.PendingIntent;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.Scope;
import java.util.Arrays;

@CapacitorPlugin(name = "GoogleDriveAuth")
public class GoogleDriveAuthPlugin extends Plugin {
    private ActivityResultLauncher<IntentSenderRequest> authorizationLauncher;
    private PluginCall pendingCall;

    @Override
    public void load() {
        authorizationLauncher = getActivity().getActivityResultRegistry().register(
            "autoassembler.googleDriveAuthorization",
            new ActivityResultContracts.StartIntentSenderForResult(),
            result -> {
                if (pendingCall == null) return;
                if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
                    rejectPending("Google Drive authorization was canceled.");
                    return;
                }
                try {
                    resolveToken(Identity.getAuthorizationClient(getActivity())
                        .getAuthorizationResultFromIntent(result.getData()));
                } catch (ApiException error) {
                    rejectPending("Google Drive authorization failed (Google status " + error.getStatusCode() + ").");
                }
            }
        );
    }

    @PluginMethod
    public void authorize(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (pendingCall != null) {
                call.reject("Google Drive authorization is already in progress.");
                return;
            }
            pendingCall = call;
            AuthorizationRequest request = AuthorizationRequest.builder()
                .setRequestedScopes(Arrays.asList(
                    new Scope("https://www.googleapis.com/auth/drive.readonly"),
                    new Scope("https://www.googleapis.com/auth/drive.file"),
                    new Scope("https://www.googleapis.com/auth/userinfo.email"),
                    new Scope("https://www.googleapis.com/auth/userinfo.profile")
                )).build();

            Identity.getAuthorizationClient(getActivity()).authorize(request)
                .addOnSuccessListener(result -> {
                    if (!result.hasResolution()) {
                        resolveToken(result);
                        return;
                    }
                    PendingIntent intent = result.getPendingIntent();
                    if (intent == null) {
                        rejectPending("Google did not return a Drive consent screen.");
                        return;
                    }
                    try {
                        authorizationLauncher.launch(new IntentSenderRequest.Builder(intent.getIntentSender()).build());
                    } catch (IllegalStateException error) {
                        rejectPending("Could not open the Google Drive consent screen.");
                    }
                })
                .addOnFailureListener(error -> {
                    String status = error instanceof ApiException
                        ? " (Google status " + ((ApiException) error).getStatusCode() + ")"
                        : "";
                    rejectPending("Google Drive authorization failed" + status + ".");
                });
        });
    }

    private void resolveToken(AuthorizationResult result) {
        String token = result.getAccessToken();
        if (token == null || token.isEmpty()) {
            rejectPending("Google did not return a Drive access token.");
            return;
        }
        PluginCall call = pendingCall;
        pendingCall = null;
        if (call == null) return;
        JSObject data = new JSObject();
        data.put("accessToken", token);
        call.resolve(data);
    }

    private void rejectPending(String message) {
        PluginCall call = pendingCall;
        pendingCall = null;
        if (call != null) call.reject(message);
    }

    @Override
    protected void handleOnDestroy() {
        authorizationLauncher.unregister();
        rejectPending("Google Drive authorization was interrupted.");
        super.handleOnDestroy();
    }
}
