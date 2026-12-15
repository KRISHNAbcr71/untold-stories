const mongoose = require('mongoose')
const CategoryOffer = require('../../models/CategoryOffer');
const Category = require('../../models/Category');


// Load Category Offers Page
const loadCategoryOffers = async (req, res) => {
    try {

        // Fetch available categories for the Add Offer form
        const categories = await Category.find({
            isListed: true,
            isDeleted: false
        }).sort({ name: 1 });


        // Fetch all non-deleted category offers
        const offers = await CategoryOffer.find({
            isDeleted: false
        })
            .populate('category', 'name')
            .sort({ createdAt: -1 });


        return res.render('category-offer', {
            categories,
            offers
        });

    } catch (error) {
        console.error('Category offers page loading error:', error);
        return res.status(500).render('500');
    }
};



// Convert date input into a valid Date object
const parseDateInput = (dateString, isEndDate = false) => {

    if (
        typeof dateString !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(dateString)
    ) {
        return null;
    }

    const [year, month, day] = dateString.split('-').map(Number);

    const date = new Date(year, month - 1, day);

    // Reject invalid calendar dates
    if (
        date.getFullYear() !== year ||
        date.getMonth() !== month - 1 ||
        date.getDate() !== day
    ) {
        return null;
    }

    // Include the entire end date in the offer validity period
    if (isEndDate) {
        date.setHours(23, 59, 59, 999);
    }

    return date;
}


// Get today's date in YYYY-MM-DD format
const getTodayDateString = () => {

    const today = new Date();

    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const day = String(today.getDate()).padStart(2, '0');

    return `${year}-${month}-${day}`;
}


// Create Category Offer
const createCategoryOffer = async (req, res) => {
    try {

        const {
            name,
            category,
            discountPercentage,
            startDate,
            endDate
        } = req.body || {};


        // Validate offer name
        const offerName = typeof name === 'string' ? name.trim() : '';

        if (!offerName) {
            return res.status(400).json({
                success: false,
                message: 'Offer name is required.'
            });
        }

        // Check whether an active offer already uses this name
        const existingOffer = await CategoryOffer.findOne({
            name: offerName,
            isDeleted: false
        });

        if (existingOffer) {
            return res.status(400).json({
                success: false,
                message: 'An offer with this name already exists.'
            });
        }


        // Validate category ID
        if (!category || !mongoose.Types.ObjectId.isValid(category)) {
            return res.status(400).json({
                success: false,
                message: 'Please select a valid category.'
            });
        }


        // Check whether the category exists and is available
        const existingCategory = await Category.findOne({
            _id: category,
            isListed: true,
            isDeleted: false
        });

        if (!existingCategory) {
            return res.status(400).json({
                success: false,
                message: 'Selected category is unavailable.'
            });
        }


        // Validate discount percentage
        const discount = Number(discountPercentage);

        if (
            discountPercentage === undefined ||
            discountPercentage === null ||
            discountPercentage === '' ||
            !Number.isFinite(discount) ||
            discount < 1 ||
            discount > 100
        ) {
            return res.status(400).json({
                success: false,
                message: 'Discount must be between 1% and 100%.'
            });
        }


        // Validate dates
        if (!startDate || !endDate) {
            return res.status(400).json({
                success: false,
                message: 'Both start date and end date are required.'
            });
        }

        // Prevent past start dates
        if (startDate < getTodayDateString()) {
            return res.status(400).json({
                success: false,
                message: 'Start date cannot be in the past.'
            });
        }

        // Convert date strings into Date objects
        const offerStartDate = parseDateInput(startDate);
        const offerEndDate = parseDateInput(endDate, true);

        if (!offerStartDate || !offerEndDate) {
            return res.status(400).json({
                success: false,
                message: 'Please provide valid dates.'
            });
        }

        // End date must be later than start date
        if (endDate <= startDate) {
            return res.status(400).json({
                success: false,
                message: 'End date must be later than start date.'
            });
        }


        // Create and save the offer
        const newOffer = new CategoryOffer({
            name: offerName,
            category,
            discountPercentage: discount,
            startDate: offerStartDate,
            endDate: offerEndDate
        });

        await newOffer.save();


        return res.status(201).json({
            success: true,
            message: 'Category offer created successfully.'
        });

    } catch (error) {
        if (error.code === 11000) {
            return res.status(400).json({
                success: false,
                message: 'An offer with this name already exists.'
            });
        }

        if (error.name === 'ValidationError') {
            return res.status(400).json({
                success: false,
                message: 'Please check the offer details and try again.'
            });
        }

        return res.status(500).json({
            success: false,
            message: 'Something went wrong while creating the offer.'
        });
    }
}




// Update Category Offer
const updateCategoryOffer = async (req, res) => {
    try {

        const { id } = req.params;

        const {
            name,
            category,
            discountPercentage,
            startDate,
            endDate
        } = req.body || {};


        // Validate offer ID
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid offer ID.'
            });
        }


        // Validate offer name
        const offerName = typeof name === 'string' ? name.trim() : '';

        if (!offerName) {
            return res.status(400).json({
                success: false,
                message: 'Offer name is required.'
            });
        }


        // Check whether another active offer uses this name
        const existingOffer = await CategoryOffer.findOne({
            name: offerName,
            isDeleted: false,
            _id: { $ne: id }
        });

        if (existingOffer) {
            return res.status(400).json({
                success: false,
                message: 'An offer with this name already exists.'
            });
        }


        // Find the offer being edited
        const offer = await CategoryOffer.findOne({
            _id: id,
            isDeleted: false
        });

        if (!offer) {
            return res.status(404).json({
                success: false,
                message: 'Category offer not found.'
            });
        }


        // Validate category ID
        if (!category || !mongoose.Types.ObjectId.isValid(category)) {
            return res.status(400).json({
                success: false,
                message: 'Please select a valid category.'
            });
        }


        // Check whether the category exists and is available
        const existingCategory = await Category.findOne({
            _id: category,
            isListed: true,
            isDeleted: false
        });

        if (!existingCategory) {
            return res.status(400).json({
                success: false,
                message: 'Selected category is unavailable.'
            });
        }


        // Validate discount percentage
        const discount = Number(discountPercentage);

        if (
            discountPercentage === undefined ||
            discountPercentage === null ||
            discountPercentage === '' ||
            !Number.isFinite(discount) ||
            discount < 1 ||
            discount > 100
        ) {
            return res.status(400).json({
                success: false,
                message: 'Discount must be between 1% and 100%.'
            });
        }


        // Validate dates
        if (!startDate || !endDate) {
            return res.status(400).json({
                success: false,
                message: 'Both start date and end date are required.'
            });
        }

        const offerStartDate = parseDateInput(startDate);
        const offerEndDate = parseDateInput(endDate, true);

        if (!offerStartDate || !offerEndDate) {
            return res.status(400).json({
                success: false,
                message: 'Please provide valid dates.'
            });
        }

        if (endDate <= startDate) {
            return res.status(400).json({
                success: false,
                message: 'End date must be later than start date.'
            });
        }


        // Update offer details
        offer.name = offerName;
        offer.category = category;
        offer.discountPercentage = discount;
        offer.startDate = offerStartDate;
        offer.endDate = offerEndDate;

        await offer.save();


        return res.status(200).json({
            success: true,
            message: 'Category offer updated successfully.'
        });

    } catch (error) {
        console.error('Category offer update error:', error);

        if (error.code === 11000) {
            return res.status(400).json({
                success: false,
                message: 'An offer with this name already exists.'
            });
        }

        if (error.name === 'ValidationError') {
            return res.status(400).json({
                success: false,
                message: 'Please check the offer details and try again.'
            });
        }

        return res.status(500).json({
            success: false,
            message: 'Something went wrong while updating the offer.'
        });
    }
};



module.exports = {
    loadCategoryOffers,
    createCategoryOffer,
    updateCategoryOffer
};

