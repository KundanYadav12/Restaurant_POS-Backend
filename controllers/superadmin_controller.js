const SuperAdminRepository = require('../repositories/superadmin_repository');
const UserRepository = require('../repositories/user_repository');
const OTPService = require('../services/otp_service');
const bcrypt = require('bcryptjs');

class SuperAdminController {
  static async getDashboard(req, res) {
    try {
      const stats = await SuperAdminRepository.getPlatformStats();
      return res.json(stats);
    } catch (err) {
      console.error(err);
      return res.status(500).json({ error: 'Failed to fetch platform metrics.' });
    }
  }

  static async getRestaurants(req, res) {
    try {
      const restaurants = await SuperAdminRepository.getAllRestaurants();
      return res.json(restaurants);
    } catch (err) {
      console.error(err);
      return res.status(500).json({ error: 'Failed to retrieve tenants.' });
    }
  }

  static async getSubscriptionPlans(req, res) {
    try {
      const plans = await SuperAdminRepository.getAllSubscriptionPlans();
      return res.json(plans);
    } catch (err) {
      console.error(err);
      return res.status(500).json({ error: 'Failed to retrieve subscription plans.' });
    }
  }

  /**
   * Provision New Tenant & Send Hashed OTP Verification Email to Owner
   */
  static async createRestaurant(req, res) {
    const {
      name, domain, logo_url, address, phone, email, gst_number,
      owner_name, owner_email, owner_mobile,
      subscription_plan_id, duration_months, max_user_limit, max_manager_limit, max_cashier_limit,
      admin_username, admin_password
    } = req.body;

    const targetEmail = owner_email || email;
    const targetOwnerName = owner_name || `${name} Owner`;

    if (!name || !targetEmail) {
      return res.status(400).json({ error: 'Restaurant Name and Owner Email are required.' });
    }

    try {
      // 1. Create Restaurant Record
      const restaurantId = await SuperAdminRepository.createRestaurant({
        name, domain, logo_url, address, phone, email: targetEmail,
        owner_name: targetOwnerName, owner_email: targetEmail, owner_mobile: owner_mobile || phone,
        gst_number, subscription_plan_id: subscription_plan_id || 1,
        duration_months: duration_months || 12,
        max_user_limit: max_user_limit || 5,
        max_manager_limit: max_manager_limit || 2,
        max_cashier_limit: max_cashier_limit || 3,
        subscription_status: 'active'
      });

      // 2. Provision Owner User Account in Pending Activation State (unless password is explicitly specified)
      const username = admin_username || targetEmail.split('@')[0] || `admin_${restaurantId}`;
      const passwordHash = admin_password ? await bcrypt.hash(admin_password, 10) : 'PENDING_OTP_ACTIVATION';
      
      const userId = await UserRepository.create({
        restaurant_id: restaurantId,
        name: targetOwnerName,
        username,
        email: targetEmail,
        password_hash: passwordHash,
        role: 'admin',
        is_active: admin_password ? 1 : 0
      });

      // 3. Dispatch OTP Email Notification
      await OTPService.createAndSendOTP({
        email: targetEmail,
        ownerName: targetOwnerName,
        restaurantName: name,
        restaurantId
      });

      await SuperAdminRepository.addAuditLog(
        restaurantId,
        req.user.id,
        'RESTAURANT_CREATED',
        `Restaurant '${name}' created by Super Admin (ID: ${restaurantId}) & dispatched OTP invitation to ${targetEmail}`,
        req.ip,
        {
          user_name: req.user.name || 'Super Admin',
          user_role: req.user.role || 'super_admin',
          prev_name: null,
          new_name: name,
          prev_logo: null,
          new_logo: logo_url || null
        }
      );

      return res.status(201).json({
        message: `Tenant created successfully. Verification OTP dispatched to ${targetEmail}.`,
        restaurantId,
        ownerUserId: userId,
        ownerEmail: targetEmail
      });
    } catch (err) {
      console.error(err);
      return res.status(500).json({ error: 'Failed to provision restaurant tenant.' });
    }
  }

  static async updateRestaurant(req, res) {
    const {
      name, domain, logo_url, address, phone, email, owner_name, owner_email, owner_mobile,
      gst_number, subscription_plan_id, max_user_limit, max_manager_limit, max_cashier_limit,
      subscription_status, subscription_expires_at
    } = req.body;
    const restaurantId = req.params.id;

    try {
      const existingRest = await SuperAdminRepository.getRestaurantById(restaurantId);
      const prevName = existingRest?.name || null;
      const prevLogo = existingRest?.logo_url || null;

      const success = await SuperAdminRepository.updateRestaurant(restaurantId, {
        name, domain, logo_url, address, phone, email, owner_name, owner_email, owner_mobile,
        gst_number, subscription_plan_id, max_user_limit, max_manager_limit, max_cashier_limit,
        subscription_status, subscription_expires_at
      });

      if (!success) {
        return res.status(404).json({ error: 'Restaurant not found.' });
      }

      if ((name && name !== prevName) || (logo_url !== undefined && logo_url !== prevLogo)) {
        await SuperAdminRepository.addAuditLog(
          restaurantId,
          req.user.id,
          'RESTAURANT_PROFILE_UPDATED',
          `Restaurant Profile updated. Name: '${prevName}' -> '${name || prevName}'`,
          req.ip,
          {
            user_name: req.user.name || 'Super Admin',
            user_role: req.user.role || 'super_admin',
            prev_name: prevName,
            new_name: name || prevName,
            prev_logo: prevLogo,
            new_logo: logo_url !== undefined ? logo_url : prevLogo
          }
        );
      } else {
        await SuperAdminRepository.addAuditLog(restaurantId, req.user.id, 'TENANT_UPDATE', `Updated settings for Restaurant ID: ${restaurantId}`, req.ip);
      }

      return res.json({ message: 'Restaurant updated successfully.' });
    } catch (err) {
      console.error(err);
      return res.status(500).json({ error: 'Failed to update restaurant.' });
    }
  }

  /**
   * Renew / Extend Subscription
   */
  static async renewSubscription(req, res) {
    const { duration_months, custom_expiry_date } = req.body;
    const restaurantId = req.params.id;

    try {
      const success = await SuperAdminRepository.renewSubscription(restaurantId, duration_months, custom_expiry_date);
      if (!success) {
        return res.status(404).json({ error: 'Restaurant not found.' });
      }

      await SuperAdminRepository.addAuditLog(null, req.user.id, 'TENANT_RENEW', `Renewed subscription for Restaurant ID ${restaurantId} (+${duration_months || 'custom'} months)`, req.ip);
      return res.json({ message: 'Subscription renewed and tenant reactivated successfully.' });
    } catch (err) {
      console.error(err);
      return res.status(500).json({ error: 'Failed to renew subscription.' });
    }
  }

  static async toggleStatus(req, res) {
    const { status } = req.body;
    const restaurantId = req.params.id;

    if (!['active', 'suspended', 'expired', 'trial', 'cancelled'].includes(status)) {
      return res.status(400).json({ error: 'Invalid subscription status.' });
    }

    try {
      const success = await SuperAdminRepository.setSubscriptionStatus(restaurantId, status);
      if (!success) {
        return res.status(404).json({ error: 'Restaurant not found.' });
      }

      await SuperAdminRepository.addAuditLog(null, req.user.id, 'TENANT_STATUS_TOGGLE', `Updated subscription status of Restaurant ID ${restaurantId} to: ${status}`, req.ip);
      return res.json({ message: `Restaurant subscription status changed to ${status}.` });
    } catch (err) {
      console.error(err);
      return res.status(500).json({ error: 'Failed to alter subscription status.' });
    }
  }

  static async deleteRestaurant(req, res) {
    const restaurantId = req.params.id;
    try {
      const restaurant = await SuperAdminRepository.getRestaurantById(restaurantId);
      if (!restaurant) {
        return res.status(404).json({ error: 'Restaurant tenant not found.' });
      }

      const success = await SuperAdminRepository.deleteRestaurant(restaurantId);
      if (!success) {
        return res.status(400).json({ error: 'Failed to delete restaurant tenant.' });
      }

      await SuperAdminRepository.addAuditLog(null, req.user.id, 'TENANT_DELETE', `Deleted restaurant tenant "${restaurant.name}" (ID: ${restaurantId})`, req.ip);
      return res.json({ message: `Restaurant "${restaurant.name}" deleted successfully.` });
    } catch (err) {
      console.error('Delete restaurant error:', err);
      return res.status(500).json({ error: 'Failed to delete restaurant tenant.' });
    }
  }

  static async resendOwnerOTP(req, res) {
    const restaurantId = req.params.id;
    try {
      const restaurant = await SuperAdminRepository.getRestaurantById(restaurantId);
      if (!restaurant) {
        return res.status(404).json({ error: 'Restaurant tenant not found.' });
      }

      const targetEmail = restaurant.owner_email || restaurant.email;
      if (!targetEmail) {
        return res.status(400).json({ error: 'No owner email address associated with this restaurant.' });
      }

      await OTPService.createAndSendOTP({
        email: targetEmail,
        ownerName: restaurant.owner_name || `${restaurant.name} Owner`,
        restaurantName: restaurant.name,
        restaurantId
      });

      await SuperAdminRepository.addAuditLog(null, req.user.id, 'TENANT_RESEND_OTP', `Resent invitation OTP code to ${targetEmail} for restaurant "${restaurant.name}"`, req.ip);
      return res.json({ message: `Verification OTP code successfully resent to ${targetEmail}.` });
    } catch (err) {
      console.error('Resend tenant OTP error:', err);
      return res.status(500).json({ error: 'Failed to resend OTP verification email.' });
    }
  }

  static async getLogs(req, res) {
    const limit = req.query.limit || 50;
    const offset = req.query.offset || 0;

    try {
      const logs = await SuperAdminRepository.getGlobalAuditLogs(limit, offset);
      return res.json(logs);
    } catch (err) {
      console.error(err);
      return res.status(500).json({ error: 'Failed to retrieve logs.' });
    }
  }

  /**
   * Get Google AI Studio Gemini Configuration (Masked for Security)
   */
  static async getAiConfig(req, res) {
    try {
      const AiConfigRepository = require('../repositories/ai_config_repository');
      const config = await AiConfigRepository.getMaskedConfig();
      return res.json(config);
    } catch (err) {
      console.error('[SuperAdminController.getAiConfig Error]', err);
      return res.status(500).json({ error: 'Failed to retrieve AI configuration.' });
    }
  }

  /**
   * Update Google AI Studio Gemini Configuration
   */
  static async updateAiConfig(req, res) {
    const { api_key, model_name, is_enabled } = req.body;
    try {
      const AiConfigRepository = require('../repositories/ai_config_repository');
      const updatedConfig = await AiConfigRepository.updateConfig({ api_key, model_name, is_enabled });

      await SuperAdminRepository.addAuditLog(
        null,
        req.user.id,
        'AI_CONFIG_UPDATE',
        `Updated Google Gemini AI settings (Model: ${model_name || 'gemini-2.5-flash'}, Enabled: ${is_enabled ? 'Yes' : 'No'})`,
        req.ip
      );

      return res.json({
        message: 'Google Gemini AI configuration updated successfully.',
        config: updatedConfig
      });
    } catch (err) {
      console.error('[SuperAdminController.updateAiConfig Error]', err);
      return res.status(500).json({ error: 'Failed to update AI configuration.' });
    }
  }

  /**
   * Test Google AI Studio Gemini API Connection
   */
  static async testAiConnection(req, res) {
    const { api_key } = req.body;
    try {
      const { testGeminiApiKeyConnection } = require('../utils/menu_ai_ocr_helper');
      const result = await testGeminiApiKeyConnection(api_key);
      return res.json(result);
    } catch (err) {
      return res.status(400).json({ error: err.message || 'Gemini API connection test failed.' });
    }
  }

  /**
   * Mobile App Version Management
   */
  static async getMobileVersions(req, res) {
    try {
      const versions = await SuperAdminRepository.getAllMobileVersions();
      return res.json(versions);
    } catch (err) {
      console.error(err);
      return res.status(500).json({ error: 'Failed to retrieve mobile versions.' });
    }
  }

  static async createMobileVersion(req, res) {
    const {
      version_name, version_code, is_latest, is_required, release_notes,
      min_version, min_version_code, is_active
    } = req.body;

    if (!version_name || !version_code) {
      return res.status(400).json({ error: 'Version name and version code are required.' });
    }

    try {
      if (is_latest) {
        await SuperAdminRepository.resetLatestMobileVersion();
      }

      const versionId = await SuperAdminRepository.createMobileVersion({
        version_name,
        version_code: parseInt(version_code, 10),
        is_latest: is_latest ? 1 : 0,
        is_required: is_required ? 1 : 0,
        release_notes,
        min_version,
        min_version_code: min_version_code ? parseInt(min_version_code, 10) : null,
        is_active: is_active !== undefined ? (is_active ? 1 : 0) : 1,
        created_by: req.user.id
      });

      await SuperAdminRepository.addAuditLog(
        null,
        req.user.id,
        'MOBILE_VERSION_CREATED',
        `Created mobile app version ${version_name} (Code: ${version_code})`,
        req.ip
      );

      return res.status(201).json({
        message: 'Mobile app version created successfully.',
        id: versionId
      });
    } catch (err) {
      console.error(err);
      if (err.code === 'ER_DUP_ENTRY') {
        return res.status(400).json({ error: `Version code ${version_code} is already in use. It must increase for every release.` });
      }
      return res.status(500).json({ error: 'Failed to create mobile app version.' });
    }
  }

  static async updateMobileVersion(req, res) {
    const { id } = req.params;
    const {
      version_name, version_code, is_latest, is_required, release_notes,
      min_version, min_version_code, is_active
    } = req.body;

    if (!version_name || !version_code) {
      return res.status(400).json({ error: 'Version name and version code are required.' });
    }

    try {
      if (is_latest) {
        await SuperAdminRepository.resetLatestMobileVersion();
      }

      const success = await SuperAdminRepository.updateMobileVersion(id, {
        version_name,
        version_code: parseInt(version_code, 10),
        is_latest: is_latest ? 1 : 0,
        is_required: is_required ? 1 : 0,
        release_notes,
        min_version,
        min_version_code: min_version_code ? parseInt(min_version_code, 10) : null,
        is_active: is_active ? 1 : 0
      });

      if (!success) {
        return res.status(404).json({ error: 'Mobile version not found.' });
      }

      await SuperAdminRepository.addAuditLog(
        null,
        req.user.id,
        'MOBILE_VERSION_UPDATED',
        `Updated mobile app version ${version_name} (Code: ${version_code})`,
        req.ip
      );

      return res.json({ message: 'Mobile app version updated successfully.' });
    } catch (err) {
      console.error(err);
      if (err.code === 'ER_DUP_ENTRY') {
        return res.status(400).json({ error: `Version code ${version_code} is already in use.` });
      }
      return res.status(500).json({ error: 'Failed to update mobile app version.' });
    }
  }

  static async deleteMobileVersion(req, res) {
    const { id } = req.params;
    try {
      const success = await SuperAdminRepository.deleteMobileVersion(id);
      if (!success) {
        return res.status(404).json({ error: 'Mobile version not found.' });
      }

      await SuperAdminRepository.addAuditLog(
        null,
        req.user.id,
        'MOBILE_VERSION_DELETED',
        `Deleted mobile app version ID: ${id}`,
        req.ip
      );

      return res.json({ message: 'Mobile app version deleted successfully.' });
    } catch (err) {
      console.error(err);
      return res.status(500).json({ error: 'Failed to delete mobile app version.' });
    }
  }

  /* ========================================================================= */
  /* DISTRIBUTOR MANAGEMENT                                                    */
  /* ========================================================================= */
  static async getDistributors(req, res) {
    try {
      const distributors = await SuperAdminRepository.getAllDistributors();
      return res.json(distributors);
    } catch (err) {
      console.error(err);
      return res.status(500).json({ error: 'Failed to retrieve distributors.' });
    }
  }

  static async createDistributor(req, res) {
    const { name, contact_person, email, phone, address } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Distributor name is required.' });
    }

    try {
      const id = await SuperAdminRepository.createDistributor({
        name: name.trim(),
        contact_person,
        email,
        phone,
        address
      });

      await SuperAdminRepository.addAuditLog(
        null,
        req.user.id,
        'DISTRIBUTOR_CREATED',
        `Created distributor '${name}' (ID: ${id})`,
        req.ip
      );

      return res.status(201).json({ message: 'Distributor created successfully.', id });
    } catch (err) {
      console.error(err);
      if (err.code === 'ER_DUP_ENTRY') {
        return res.status(400).json({ error: `Distributor '${name}' already exists.` });
      }
      return res.status(500).json({ error: 'Failed to create distributor.' });
    }
  }

  static async updateDistributor(req, res) {
    const { id } = req.params;
    const { name, contact_person, email, phone, address, is_active } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Distributor name is required.' });
    }

    try {
      const success = await SuperAdminRepository.updateDistributor(id, {
        name: name.trim(),
        contact_person,
        email,
        phone,
        address,
        is_active
      });

      if (!success) {
        return res.status(404).json({ error: 'Distributor not found.' });
      }

      await SuperAdminRepository.addAuditLog(
        null,
        req.user.id,
        'DISTRIBUTOR_UPDATED',
        `Updated distributor ID ${id} ('${name}')`,
        req.ip
      );

      return res.json({ message: 'Distributor updated successfully.' });
    } catch (err) {
      console.error(err);
      if (err.code === 'ER_DUP_ENTRY') {
        return res.status(400).json({ error: `Distributor name '${name}' is already in use.` });
      }
      return res.status(500).json({ error: 'Failed to update distributor.' });
    }
  }

  static async deleteDistributor(req, res) {
    const { id } = req.params;
    try {
      const success = await SuperAdminRepository.deleteDistributor(id);
      if (!success) {
        return res.status(404).json({ error: 'Distributor not found.' });
      }

      await SuperAdminRepository.addAuditLog(
        null,
        req.user.id,
        'DISTRIBUTOR_DELETED',
        `Deleted distributor ID: ${id}`,
        req.ip
      );

      return res.json({ message: 'Distributor deleted successfully.' });
    } catch (err) {
      console.error(err);
      return res.status(500).json({ error: 'Failed to delete distributor.' });
    }
  }

  /* ========================================================================= */
  /* LICENSE MANAGEMENT                                                        */
  /* ========================================================================= */
  static async getLicenses(req, res) {
    const { distributor_id, status, search } = req.query;
    try {
      const licenses = await SuperAdminRepository.getAllLicenses({ distributor_id, status, search });
      return res.json(licenses);
    } catch (err) {
      console.error(err);
      return res.status(500).json({ error: 'Failed to fetch licenses.' });
    }
  }

  static async generateLicenses(req, res) {
    const { distributor_id, count, subscription_plan_id, current_year_pricing, next_year_pricing } = req.body;

    if (!distributor_id) {
      return res.status(400).json({ error: 'Distributor ID is required.' });
    }
    const qty = parseInt(count) || 1;
    if (qty < 1 || qty > 500) {
      return res.status(400).json({ error: 'License count must be between 1 and 500.' });
    }

    try {
      const distributor = await SuperAdminRepository.getDistributorById(distributor_id);
      if (!distributor) {
        return res.status(404).json({ error: 'Selected distributor not found.' });
      }

      const generated = await SuperAdminRepository.generateLicenses(
        distributor_id,
        qty,
        subscription_plan_id || 1,
        parseFloat(current_year_pricing || 1500),
        parseFloat(next_year_pricing || 2000),
        req.user.id
      );

      await SuperAdminRepository.addAuditLog(
        null,
        req.user.id,
        'LICENSES_GENERATED',
        `Generated ${generated.length} unique 12-digit licenses for distributor '${distributor.name}'`,
        req.ip
      );

      return res.status(201).json({
        message: `Successfully generated ${generated.length} unique 12-digit licenses for ${distributor.name}.`,
        licenses: generated
      });
    } catch (err) {
      console.error(err);
      return res.status(500).json({ error: 'Failed to generate licenses.' });
    }
  }

  static async deleteLicense(req, res) {
    const { id } = req.params;
    try {
      const success = await SuperAdminRepository.deleteLicense(id);
      if (!success) {
        return res.status(400).json({ error: 'License not found or cannot be deleted (only unactivated available licenses can be deleted).' });
      }

      await SuperAdminRepository.addAuditLog(
        null,
        req.user.id,
        'LICENSE_DELETED',
        `Deleted available license ID: ${id}`,
        req.ip
      );

      return res.json({ message: 'License deleted successfully.' });
    } catch (err) {
      console.error(err);
      return res.status(500).json({ error: 'Failed to delete license.' });
    }
  }
}

module.exports = SuperAdminController;

