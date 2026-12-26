'use strict';
module.exports = {
  "services": {
    "Telephone": {
      "iface": "de.bmw.infotainment.Telephone",
      "fields": [
        "registerState",
        "signalQuality",
        "currentNetworkOperator",
        "lockState",
        "nadInfo"
      ],
      "instances": [
        "1",
        "2"
      ]
    },
    "DataCommunication": {
      "iface": "de.bmw.infotainment.DataCommunication",
      "fields": [
        "dataConnectionState",
        "ipAddress"
      ],
      "instances": [
        "1"
      ]
    },
    "RemoteServices": {
      "iface": "de.bmw.infotainment.remoteservices.RemoteServices",
      "fields": [
        "lscProvisioningState",
        "lscSwitch",
        "lscOtdFStatus",
        "dealerMode",
        "remote360ProvisioningState",
        "vehicleFinderSwitch"
      ],
      "instances": [
        "1"
      ]
    },
    "Provisioning": {
      "iface": "de.bmw.infotainment.telematic.provisioning.Provisioning",
      "fields": [
        "provisioningDataState",
        "provisioningUpdateState",
        "lastTimestamp",
        "updateStartable",
        "isTestOTA"
      ],
      "instances": [
        "1"
      ]
    },
    "SimProfileSelector": {
      "iface": "de.bmw.infotainment.telematic.simprofileselector.SimProfileSelector",
      "fields": [
        "profiles"
      ],
      "instances": [
        "1"
      ]
    },
    "EsimProxy": {
      "iface": "de.bmw.infotainment.telematic.esimproxy.EsimProxy",
      "fields": [
        "status",
        "lockStatus",
        "dataEnabled",
        "roamingEnabled",
        "telephonyEnabled",
        "signalStrength"
      ],
      "instances": [
        "EsimProxy_1"
      ]
    },
    "ACM": {
      "iface": "de.bmw.infotainment.telematic.acm.ACM",
      "instances": [
        "1"
      ],
      "fields": [
        "phoneState",
        "dataConnectionStatus"
      ]
    },
    "NecemaStatus": {
      "iface": "de.bmw.infotainment.security.NecemaStatus",
      "instances": [
        "de.bmw.infotainment.security.NecemaStatus"
      ],
      "fields": [
        "validBackendCertificatesPresent",
        "validType1BindingsPresent"
      ]
    }
  },
  "enums": {
    "RegisterStateEnum": {
      "EMERGENCY_CALL_READY": 10,
      "NOT_REGISTERED_AND_NOT_SEARCHING": 0,
      "NOT_REGISTERED_AND_SEARCHING": 2,
      "REGISTERED": 1,
      "REGISTERED_AND_ROAMING": 4,
      "REGISTERED_AND_ROAMING_OFF_NET": 5,
      "REGISTRATION_DENIED": 3
    },
    "AccessTechnologyEnum": {
      "E_UTRAN": 7,
      "FIVE_G": 8,
      "GSM": 0,
      "GSM_COMPACT": 1,
      "GSM_WITH_EGPRS": 3,
      "UTRAN": 2,
      "UTRAN_WITH_HSDPA": 4,
      "UTRAN_WITH_HSDPA_AND_HSUPA": 6,
      "UTRAN_WITH_HSUPA": 5
    },
    "LockStateEnum": {
      "ERROR": 6,
      "READY": 0,
      "SIM_NOT_AVAILABLE": 5,
      "SIM_PIN_LOCK": 1,
      "SIM_PUK_LOCK": 2
    },
    "DataConnectionStateEnum": {
      "CONNECTED": 2,
      "CONNECTING": 1,
      "DISCONNECTED": 0,
      "DISCONNECTING": 3
    },
    "LscProvisioningState": {
      "LSC_CUSTOMER_ENABLED": 1,
      "LSC_NOT_ENABLED": 0,
      "LSC_OTD_ENABLED": 2
    },
    "LscSwitch": {
      "LSC_CA_OFF": 0,
      "LSC_CA_ON": 1
    },
    "ProvisioningDataState": {
      "DAS": 2,
      "NOT_AVAILABLE": 1,
      "OTA": 3,
      "UNKNOWN": 0
    },
    "ProvisioningUpdateState": {
      "IDLE": 1,
      "UNKNOWN": 0,
      "UPDATE_ACTIVE": 2,
      "UPDATE_FAILED": 3,
      "UPDATE_SUCCESS": 4
    },
    "Remote360ProvisioningStateEnum": {
      "REMOTE360_AVAILABLE": 1,
      "REMOTE360_NOT_AVAILABLE": 0
    },
    "VehicleFinderSwitchEnum": {
      "VEHICLEFINDER_OFF": 0,
      "VEHICLEFINDER_ON": 1
    },
    "ProfileLockReason": {
      "NO_LOCK": 0,
      "PERMANENT_LOCK": 4,
      "PIN_LOCK": 2,
      "PUK_LOCK": 3,
      "USER_LOCK": 1
    },
    "ProfileStatus": {
      "CONFIRM_ONBOARDING": 5,
      "DISABLED": 1,
      "ENABLED": 0,
      "ERROR_CONNECTIVITY": 4,
      "NO_PROFILE": 2,
      "ONBOARDING": 3,
      "USED_IN_ANOTHER_VEHICLE": 6
    },
    "CSimProfileStatus": {
      "DISABLED": 1,
      "ENABLED": 0
    },
    "ACMPhoneDeviceState": {"UNKNOWN":0,"UNAVAILABLE":1,"AVAILABLE":2,"IN_USE_RESERVED":3,"IN_USE_CALL":4},
    "ACMConnectionStatus": {
      "CONNECTED": 3,
      "DISCONNECTED": 2,
      "ECALL": 4,
      "NO_DEVICE": 1,
      "UNKNOWN": 0
    },
    "ACMDeviceType": {
      "BMW": 0,
      "CUSTOMER": 1
    },
    "ACMAccessTechnology": {
      "FIVE_G": 9,
      "GSM": 1,
      "GSM_COMPACT": 2,
      "GSM_EDGE": 4,
      "LTE": 8,
      "UMTS": 3,
      "UMTS_HSDPA": 5,
      "UMTS_HSPA": 7,
      "UMTS_HSUPA": 6,
      "UNKNOWN": 0
    }
  },
  "types": {
    "Telephone.registerState": "RegisterStateUnion",
    "Telephone.signalQuality": "SignalQualityUnion",
    "Telephone.currentNetworkOperator": "CurrentNetworkOperatorUnion",
    "Telephone.lockState": "LockStateEnum",
    "DataCommunication.dataConnectionState": "DataConnectionStateEnum",
    "RemoteServices.lscProvisioningState": "LscProvisioningState",
    "RemoteServices.lscSwitch": "LscSwitch",
    "Provisioning.provisioningDataState": "ProvisioningDataState",
    "Provisioning.provisioningUpdateState": "ProvisioningUpdateState",
    "Provisioning.lastTimestamp": "LastProvTime",
    "Provisioning.updateStartable": "Bool",
    "Provisioning.isTestOTA": "Bool",
    "RemoteServices.lscOtdFStatus": "UInt16",
    "RemoteServices.dealerMode": "Bool",
    "RemoteServices.remote360ProvisioningState": "Remote360ProvisioningStateEnum",
    "RemoteServices.vehicleFinderSwitch": "VehicleFinderSwitchEnum",
    "Telephone.nadInfo": "NADInfoUnion",
    "SimProfileSelector.profiles": "CSimProfile",
    "EsimProxy.status": "ProfileStatus",
    "EsimProxy.lockStatus": "ProfileLockStatus",
    "EsimProxy.dataEnabled": "Bool",
    "EsimProxy.roamingEnabled": "Bool",
    "EsimProxy.telephonyEnabled": "Bool",
    "EsimProxy.signalStrength": "Int16",
    "DataCommunication.ipAddress": "IPAddressUnion",
    "ACM.phoneState": "PhoneDeviceState",
    "ACM.dataConnectionStatus": "DataConnectionStatus",
    "NecemaStatus.validBackendCertificatesPresent": "Bool",
    "NecemaStatus.validType1BindingsPresent": "Bool"
  }
};
